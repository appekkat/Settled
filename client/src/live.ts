import { useEffect, useRef } from 'react';
import { fetchCurrentUser, type LiveChangeEvent } from './api';

export interface GroupLiveOptions {
  groupId: string;
  /** False while the page is on a "not found" or "error" screen. */
  enabled?: boolean;
  /** A change signal arrived. Refetch quietly and pass the event for edit warnings. */
  onChange: (event: LiveChangeEvent) => void;
  /** The tab became visible, the network returned, or the stream reconnected. */
  onRefresh: () => void;
  onSessionExpired: () => void;
}

function parseChange(data: string): LiveChangeEvent | null {
  try {
    const value = JSON.parse(data) as Partial<LiveChangeEvent> | null;
    if (!value || typeof value !== 'object') return null;
    if (typeof value.entity !== 'string' || typeof value.action !== 'string') return null;
    return value as LiveChangeEvent;
  } catch {
    return null;
  }
}

/**
 * Opens one authenticated Server-Sent Events stream for a group. Change
 * signals only say that something changed; the page refetches through the
 * normal API. Reconnects with backoff, refetches when the tab becomes visible
 * or the network returns, and closes on logout, expiry or unmount.
 */
export function useGroupLive({
  groupId,
  enabled = true,
  onChange,
  onRefresh,
  onSessionExpired,
}: GroupLiveOptions): void {
  const onChangeRef = useRef(onChange);
  const onRefreshRef = useRef(onRefresh);
  const onExpiredRef = useRef(onSessionExpired);
  onChangeRef.current = onChange;
  onRefreshRef.current = onRefresh;
  onExpiredRef.current = onSessionExpired;

  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') return;

    let source: EventSource | null = null;
    let stopped = false;
    let retryTimer: number | null = null;
    let checkingSession = false;
    let attempt = 0;

    function clearRetry(): void {
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
        retryTimer = null;
      }
    }

    function closeSource(): void {
      if (source) {
        source.close();
        source = null;
      }
    }

    function scheduleRetry(): void {
      if (stopped || retryTimer !== null) return;
      const delay = Math.min(1000 * 2 ** attempt, 15_000);
      attempt += 1;
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        if (stopped) return;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          // Wait for the "online" event, which calls reconnectNow().
          return;
        }
        connect();
      }, delay);
    }

    function connect(): void {
      if (stopped) return;
      clearRetry();
      closeSource();

      let nextSource: EventSource;
      try {
        nextSource = new EventSource(
          `/api/groups/${encodeURIComponent(groupId)}/events`,
        );
      } catch {
        scheduleRetry();
        return;
      }
      source = nextSource;

      nextSource.addEventListener('ready', () => {
        attempt = 0;
      });

      nextSource.addEventListener('change', (event) => {
        attempt = 0;
        const parsed = parseChange((event as MessageEvent<string>).data);
        if (parsed) onChangeRef.current(parsed);
      });

      nextSource.addEventListener('expired', () => {
        stopped = true;
        clearRetry();
        closeSource();
        onExpiredRef.current();
      });

      nextSource.onerror = () => {
        if (stopped || source !== nextSource) return;
        closeSource();
        if (checkingSession) return;
        checkingSession = true;
        fetchCurrentUser().then(
          (user) => {
            checkingSession = false;
            if (stopped) return;
            if (!user) {
              stopped = true;
              clearRetry();
              onExpiredRef.current();
              return;
            }
            scheduleRetry();
          },
          () => {
            checkingSession = false;
            if (!stopped) scheduleRetry();
          },
        );
      };
    }

    function reconnectNow(): void {
      if (stopped) return;
      attempt = 0;
      connect();
    }

    function handleVisibility(): void {
      if (document.visibilityState !== 'visible' || stopped) return;
      onRefreshRef.current();
      if (!source || source.readyState === EventSource.CLOSED) reconnectNow();
    }

    function handleOnline(): void {
      if (stopped) return;
      onRefreshRef.current();
      reconnectNow();
    }

    connect();
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);

    return () => {
      stopped = true;
      clearRetry();
      closeSource();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
    };
  }, [groupId, enabled]);
}
