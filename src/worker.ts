import { UserOutboxRepo } from "./repo";
import { Publisher } from "./sqs";

export class OutboxWorker {
  constructor(
    private readonly repo: UserOutboxRepo,
    private readonly publisher: Publisher
  ) {}

  async runOnce(batchSize = 10): Promise<number> {
    const rows = await this.repo.getPendingOutbox(batchSize);

    for (const row of rows) {
      try {
        await this.publisher.publish(row.topic, row.payload);
        await this.repo.markSent(row.id);
      } catch (_error) {
        await this.repo.markFailed(row.id);
      }
    }

    return rows.length;
  }
}
