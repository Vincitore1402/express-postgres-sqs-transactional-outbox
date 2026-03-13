import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import request from "supertest";
import { Pool } from "pg";
import {
  CreateQueueCommand,
  GetQueueUrlCommand,
  ReceiveMessageCommand,
  SQSClient
} from "@aws-sdk/client-sqs";
import { GenericContainer, StartedTestContainer, Wait } from "testcontainers";
import { createApp } from "../src/app";
import { Database } from "../src/db";
import { UserOutboxRepo } from "../src/repo";
import { UserService } from "../src/service";
import { SqsPublisher } from "../src/sqs";
import { OutboxWorker } from "../src/worker";

const hasDocker = spawnSync("docker", ["info"], { stdio: "ignore" }).status === 0;
const describeWithDocker = hasDocker ? describe : describe.skip;

describeWithDocker("Smoke E2E", () => {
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

  test("endpoint then worker publishes to SQS", async () => {
    const service = new UserService(repo);
    const app = createApp(service);
    const worker = new OutboxWorker(repo, new SqsPublisher(sqsClient, queueUrl));

    const userId = randomUUID();
    const endpointRes = await request(app)
      .post(`/users/${userId}`)
      .send({ email: "smoke@test.dev", status: "active" });

    expect(endpointRes.status).toBe(200);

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
  });
});
