import { Pool, PoolClient, QueryResult, QueryResultRow } from "pg";

export type SqlParams = unknown[];

export interface Queryable {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: SqlParams
  ): Promise<QueryResult<T>>;
}

export class Database {
  constructor(private readonly pool: Pool) {}

  async query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: SqlParams
  ): Promise<QueryResult<T>> {
    return this.pool.query<T>(text, params as never[] | undefined);
  }

  async withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await fn(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export function createPoolFromEnv(): Pool {
  return new Pool({
    host: process.env.PGHOST ?? "localhost",
    port: Number(process.env.PGPORT ?? 5432),
    user: process.env.PGUSER ?? "postgres",
    password: process.env.PGPASSWORD ?? "postgres",
    database: process.env.PGDATABASE ?? "postgres"
  });
}
