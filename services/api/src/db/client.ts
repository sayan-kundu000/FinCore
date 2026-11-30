import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';
import { PGlite } from '@electric-sql/pglite';
import type { AppConfig } from '../config/env.js';
import type { DbClient, DbExecutor, QueryResult } from './types.js';

function normalizePGliteParams(params?: unknown[]): unknown[] | undefined {
  if (!params) return undefined;
  return params.map((p) => {
    if (p instanceof Date) return p.toISOString();
    return p;
  });
}

class PGliteDbClient implements DbClient {
  public readonly driver = 'pglite' as const;
  private pg: PGlite;
  private txMutex: Promise<void> = Promise.resolve();

  constructor(dataDir: string) {
    if (dataDir !== 'memory://' && !dataDir.startsWith('idb://')) {
      fs.mkdirSync(path.resolve(dataDir), { recursive: true });
    }
    this.pg = new PGlite(dataDir === 'memory://' ? undefined : path.resolve(dataDir));
  }

  async query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>> {
    const res = await this.pg.query<T>(sql, normalizePGliteParams(params));
    return {
      rows: res.rows,
      rowCount: res.affectedRows ?? res.rows.length,
    };
  }

  async exec(sql: string): Promise<void> {
    await this.pg.exec(sql);
  }

  async withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    // Serialize concurrent transactions cleanly on single-connection PGlite while still exercising
    // real SQL BEGIN/COMMIT/ROLLBACK, row locking, and deferred constraint triggers.
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const prev = this.txMutex;
    this.txMutex = prev.then(() => gate);
    await prev;

    try {
      return await this.pg.transaction(async (rawTx) => {
        const txExec: DbExecutor = {
          query: async <R = Record<string, unknown>>(sql: string, params?: unknown[]) => {
            const res = await rawTx.query<R>(sql, normalizePGliteParams(params));
            return {
              rows: res.rows,
              rowCount: res.affectedRows ?? res.rows.length,
            };
          },
          exec: async (sql: string) => {
            await rawTx.exec(sql);
          },
        };
        return await fn(txExec);
      });
    } finally {
      release();
    }
  }

  async ping(): Promise<boolean> {
    const res = await this.query<{ ok: number }>('SELECT 1 AS ok');
    return res.rows[0]?.ok === 1;
  }

  async close(): Promise<void> {
    await this.pg.close();
  }
}

class PostgresPoolClient implements DbClient {
  public readonly driver = 'postgres' as const;
  private pool: Pool;

  constructor(databaseUrl: string) {
    this.pool = new Pool({
      connectionString: databaseUrl,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });
  }

  async query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>> {
    const res = await this.pool.query(sql, params);
    return {
      rows: res.rows as T[],
      rowCount: res.rowCount ?? res.rows.length,
    };
  }

  async exec(sql: string): Promise<void> {
    await this.pool.query(sql);
  }

  async withTransaction<T>(fn: (tx: DbExecutor) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const txExec: DbExecutor = {
        query: async <R = Record<string, unknown>>(sql: string, params?: unknown[]) => {
          const res = await client.query(sql, params);
          return {
            rows: res.rows as R[],
            rowCount: res.rowCount ?? res.rows.length,
          };
        },
        exec: async (sql: string) => {
          await client.query(sql);
        },
      };
      const result = await fn(txExec);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async ping(): Promise<boolean> {
    const res = await this.query<{ ok: number }>('SELECT 1 AS ok');
    return res.rows[0]?.ok === 1;
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export function createDbClient(cfg: Pick<AppConfig, 'DB_DRIVER' | 'PGLITE_DATA_DIR' | 'DATABASE_URL'>): DbClient {
  if (cfg.DB_DRIVER === 'postgres') {
    return new PostgresPoolClient(cfg.DATABASE_URL);
  }
  return new PGliteDbClient(cfg.PGLITE_DATA_DIR);
}
