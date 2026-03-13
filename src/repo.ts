import { PoolClient } from "pg";
import { Database, Queryable } from "./db";

export interface OutboxRow {
  id: number;
  topic: string;
  payload: Record<string, unknown>;
  status: string;
}

export class UserOutboxRepo {
  constructor(private readonly db: Database) {}

  async withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    return this.db.withTransaction(fn);
  }

  async upsertUser(client: Queryable, id: string, email: string, status: string): Promise<void> {
    await client.query(
      `
      INSERT INTO users (id, email, status, updated_at)
      VALUES ($1, $2, $3, NOW())
      ON CONFLICT (id)
      DO UPDATE SET
        email = EXCLUDED.email,
        status = EXCLUDED.status,
        updated_at = NOW()
      `,
      [id, email, status]
    );
  }

  async insertOutbox(
    client: Queryable,
    topic: string,
    payload: Record<string, unknown>
  ): Promise<number> {
    const result = await client.query<{ id: number }>(
      `
      INSERT INTO outbox (topic, payload, status, created_at)
      VALUES ($1, $2::jsonb, 'pending', NOW())
      RETURNING id
      `,
      [topic, JSON.stringify(payload)]
    );
    return result.rows[0].id;
  }

  async getPendingOutbox(limit: number): Promise<OutboxRow[]> {
    const result = await this.db.query<OutboxRow>(
      `
      SELECT id, topic, payload, status
      FROM outbox
      WHERE status = 'pending'
      ORDER BY id ASC
      LIMIT $1
      `,
      [limit]
    );
    return result.rows;
  }

  async markSent(id: number): Promise<void> {
    await this.db.query(
      `
      UPDATE outbox
      SET status = 'sent', sent_at = NOW()
      WHERE id = $1
      `,
      [id]
    );
  }

  async markFailed(id: number): Promise<void> {
    await this.db.query(
      `
      UPDATE outbox
      SET status = 'failed'
      WHERE id = $1
      `,
      [id]
    );
  }
}
