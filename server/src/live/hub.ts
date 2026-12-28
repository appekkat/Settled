import type { Response } from 'express';

export type LiveEntity = 'expense' | 'payment' | 'member' | 'invite' | 'upi';

export type LiveAction = 'created' | 'updated' | 'deleted' | 'accepted' | 'revoked';

/** The small "something changed" signal sent to group streams. Clients refetch with the API. */
export interface LiveChange {
  entity: LiveEntity;
  action: LiveAction;
  expenseId?: string;
  paymentId?: string;
  actorId?: string;
}

export interface LiveHubOptions {
  /** Time between heartbeat comments. Default 25 seconds. */
  heartbeatIntervalMs?: number;
  /** Reconnect delay hint sent to EventSource clients, in milliseconds. */
  retryMs?: number;
}

interface Subscriber {
  id: number;
  groupId: string;
  sessionTokenHash: string;
  expiresAt: Date;
  res: Response;
  timer: ReturnType<typeof setInterval>;
  onClose: () => void;
}

/**
 * In-memory list of open Server-Sent Events streams, one set per group.
 *
 * Notifications live in this process only. This works for one server instance.
 * With several instances, a client connected to instance A does not get a
 * change made on instance B.
 */
export class LiveHub {
  private readonly subscribers = new Map<number, Subscriber>();
  private nextId = 1;
  private readonly heartbeatIntervalMs: number;
  private readonly retryMs: number;

  constructor(options: LiveHubOptions = {}) {
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? 25_000;
    this.retryMs = options.retryMs ?? 3_000;
  }

  /**
   * Starts an SSE stream. The caller must already have checked the session and
   * group membership. The stream ends by itself when the client disconnects,
   * when the session expires, or when the hub closes it.
   */
  subscribe(input: {
    groupId: string;
    sessionTokenHash: string;
    expiresAt: Date;
    res: Response;
  }): () => void {
    const { res } = input;
    const id = this.nextId++;

    const remove = () => {
      const current = this.subscribers.get(id);
      if (!current) return;
      this.subscribers.delete(id);
      clearInterval(current.timer);
      current.res.off('close', current.onClose);
    };

    const onClose = () => remove();

    const timer = setInterval(() => {
      const current = this.subscribers.get(id);
      if (!current) return;
      if (current.expiresAt.getTime() <= Date.now()) {
        this.finish(current, true);
        return;
      }
      if (!current.res.writableEnded) current.res.write(': ping\n\n');
    }, this.heartbeatIntervalMs);
    // Do not keep the Node process alive just for a heartbeat timer.
    timer.unref?.();

    const subscriber: Subscriber = {
      id,
      groupId: input.groupId,
      sessionTokenHash: input.sessionTokenHash,
      expiresAt: input.expiresAt,
      res,
      timer,
      onClose,
    };
    this.subscribers.set(id, subscriber);
    res.on('close', onClose);

    if (!res.writableEnded) {
      res.write(`retry: ${this.retryMs}\n\n`);
      res.write('event: ready\ndata: {}\n\n');
    }

    return () => this.finish(subscriber, false);
  }

  /** Sends a change signal to every open stream for the group. */
  publish(groupId: string, change: LiveChange): void {
    const payload = JSON.stringify({
      groupId,
      ...change,
      at: new Date().toISOString(),
    });
    for (const subscriber of [...this.subscribers.values()]) {
      if (subscriber.groupId !== groupId || subscriber.res.writableEnded) continue;
      subscriber.res.write(`event: change\ndata: ${payload}\n\n`);
    }
  }

  /** Ends every stream that belongs to a session, for example after logout. */
  closeSession(sessionTokenHash: string): void {
    for (const subscriber of [...this.subscribers.values()]) {
      if (subscriber.sessionTokenHash === sessionTokenHash) {
        this.finish(subscriber, true);
      }
    }
  }

  /** Ends all streams, for example when the server shuts down. */
  closeAll(): void {
    for (const subscriber of [...this.subscribers.values()]) {
      this.finish(subscriber, false);
    }
  }

  /** Number of open streams for a group. Used by tests. */
  subscriberCount(groupId: string): number {
    let count = 0;
    for (const subscriber of this.subscribers.values()) {
      if (subscriber.groupId === groupId) count += 1;
    }
    return count;
  }

  private finish(subscriber: Subscriber, notifyExpired: boolean): void {
    if (!this.subscribers.has(subscriber.id)) return;
    this.subscribers.delete(subscriber.id);
    clearInterval(subscriber.timer);
    subscriber.res.off('close', subscriber.onClose);
    if (subscriber.res.writableEnded) return;
    if (notifyExpired) subscriber.res.write('event: expired\ndata: {}\n\n');
    subscriber.res.end();
  }
}
