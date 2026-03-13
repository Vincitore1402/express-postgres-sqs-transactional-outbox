import { PoolClient } from "pg";

export interface ServiceRepo {
  withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T>;
  upsertUser(client: PoolClient, id: string, email: string, status: string): Promise<void>;
  insertOutbox(client: PoolClient, topic: string, payload: Record<string, unknown>): Promise<number>;
}

export class UserService {
  constructor(private readonly repo: ServiceRepo) {}

  async updateUserAndEnqueue(id: string, email: string, status: string): Promise<void> {
    await this.repo.withTransaction(async (client) => {
      await this.repo.upsertUser(client, id, email, status);
      await this.repo.insertOutbox(client, "user.updated", { userId: id });
    });
  }
}
