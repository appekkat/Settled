export interface QueryResultLike {
  rows: unknown[];
}

/** The small part of a pg Pool or Client that the app needs. */
export interface Queryable {
  query(text: string, params?: unknown[]): Promise<QueryResultLike>;
}

export interface TransactionClient extends Queryable {
  release(): void;
}

/** A connection pool can start a transaction on a single client. */
export interface PoolLike extends Queryable {
  connect(): Promise<TransactionClient>;
}

/**
 * Runs work in one database transaction. The transaction is committed when the
 * work succeeds. If anything fails, all changes are rolled back.
 */
export async function withTransaction<T>(
  db: Queryable,
  work: (tx: Queryable) => Promise<T>,
): Promise<T> {
  const pool = db as Partial<PoolLike>;
  if (typeof pool.connect !== 'function') {
    throw new Error('Database transactions need a connection pool.');
  }

  const client = await (db as PoolLike).connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}
