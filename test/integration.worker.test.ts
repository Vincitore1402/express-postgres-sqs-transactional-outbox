import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { Pool } from "pg";
import {
  CreateQueueCommand,
  GetQueueUrlCommand,
  ReceiveMessageCommand,
  SQSClient
} from "@aws-sdk/client-sqs";
import { GenericContainer, StartedTestContainer, Wait } from "testcontainers";
import { Database } from "../src/db";
import { UserOutboxRepo } from "../src/repo";
import { SqsPublisher } from "../src/sqs";
import { OutboxWorker } from "../src/worker";

const hasDocker = spawnSync("docker", ["info"], { stdio: "ignore" }).status === 0;
const describeWithDocker = hasDocker ? describe : describe.skip;

describeWithDocker("Worker integration (Postgres + LocalStack)", () => {
  let pgContainer: StartedTestContainer;
  let localstack: StartedTestContainer;
  let pool: Pool;
  let db: Database;
  let repo: UserOutboxRepo;
  let sqsClient: SQSClient;
  let queueUrl: string;

  beforeAll(async () => {
    pgContainer = await new GenericContainer("postgres:16-alpine")
      .withEnvironment({
        POSTGRES_USER: "postgres",
        POSTGRES_PASSWORD: "postgres",
        POSTGRES_DB: "app"
      })
      .withExposedPorts(5432)
      .withWaitStrategy(Wait.forLogMessage("database system is ready to accept connections", 2))
      .start();

    localstack = await new GenericContainer("localstack/localstack:3.5")
      .withEnvironment({
        SERVICES: "sqs",
        AWS_DEFAULT_REGION: "us-east-1"
      })
      .withExposedPorts(4566)
      .start();

    pool = new Pool({
      host: pgContainer.getHost(),
      port: pgContainer.getMappedPort(5432),
      user: "postgres",
      password: "postgres",
      database: "app"
    });

    db = new Database(pool);
    repo = new UserOutboxRepo(db);

    const schemaSql = await fs.readFile(
      path.resolve(__dirname, "../src/sql/schema.sql"),
      "utf-8"
    );
    await pool.query(schemaSql);

    sqsClient = new SQSClient({
      region: "us-east-1",
      endpoint: `http://${localstack.getHost()}:${localstack.getMappedPort(4566)}`,
      credentials: {
        accessKeyId: "test",
        secretAccessKey: "test"
      }
    });

    await sqsClient.send(new CreateQueueCommand({ QueueName: "test-queue" }));
    const queue = await sqsClient.send(new GetQueueUrlCommand({ QueueName: "test-queue" }));
    queueUrl = queue.QueueUrl ?? "";
  });

  beforeEach(async () => {
    await pool.query("TRUNCATE TABLE outbox, users");
  });

  afterAll(async () => {
    if (sqsClient) {
      sqsClient.destroy();
    }
    if (db) {
      await db.close();
    }
    if (localstack) {
      await localstack.stop();
    }
    if (pgContainer) {
      await pgContainer.stop();
    }
  });

  test("publishes pending message to SQS and marks outbox sent", async () => {
    const userId = randomUUID();
    await pool.query(
      "INSERT INTO outbox(topic, payload, status, created_at) VALUES ($1, $2::jsonb, 'pending', NOW())",
      ["user.updated", JSON.stringify({ userId })]
    );

    const publisher = new SqsPublisher(sqsClient, queueUrl);
    const worker = new OutboxWorker(repo, publisher);

    const processed = await worker.runOnce(10);
    expect(processed).toBe(1);

    const received = await sqsClient.send(
      new ReceiveMessageCommand({
        QueueUrl: queueUrl,
        MaxNumberOfMessages: 1,
        WaitTimeSeconds: 2
      })
    );

    expect(received.Messages?.length).toBe(1);
    expect(JSON.parse(received.Messages?.[0].Body ?? "{}")).toEqual({
      topic: "user.updated",
      payload: { userId }
    });

    const outbox = await pool.query("SELECT status, sent_at IS NOT NULL AS has_sent_at FROM outbox LIMIT 1");
    expect(outbox.rows[0]).toEqual({ status: "sent", has_sent_at: true });
  });

  test("marks outbox as failed when publisher errors", async () => {
    await pool.query(
      "INSERT INTO outbox(topic, payload, status, created_at) VALUES ($1, $2::jsonb, 'pending', NOW())",
      ["user.updated", JSON.stringify({ userId: randomUUID() })]
    );

    const failingPublisher = {
      publish: jest.fn(async () => {
        throw new Error("publish failed");
      })
    };

    const worker = new OutboxWorker(repo, failingPublisher);

    const processed = await worker.runOnce(10);
    expect(processed).toBe(1);

    const outbox = await pool.query("SELECT status, sent_at FROM outbox LIMIT 1");
    expect(outbox.rows[0].status).toBe("failed");
    expect(outbox.rows[0].sent_at).toBeNull();
  });
});
