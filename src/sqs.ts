import { SendMessageCommand, SQSClient } from "@aws-sdk/client-sqs";

export interface Publisher {
  publish(topic: string, payload: Record<string, unknown>): Promise<void>;
}

export function createSqsClient(endpoint: string, region = "us-east-1"): SQSClient {
  return new SQSClient({
    endpoint,
    region,
    credentials: {
      accessKeyId: "test",
      secretAccessKey: "test"
    }
  });
}

export class SqsPublisher implements Publisher {
  constructor(
    private readonly client: SQSClient,
    private readonly queueUrl: string
  ) {}

  async publish(topic: string, payload: Record<string, unknown>): Promise<void> {
    await this.client.send(
      new SendMessageCommand({
        QueueUrl: this.queueUrl,
        MessageBody: JSON.stringify({ topic, payload })
      })
    );
  }
}
