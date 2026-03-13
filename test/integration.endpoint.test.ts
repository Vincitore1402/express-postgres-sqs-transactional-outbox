import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import request from "supertest";
import { Pool } from "pg";
import { CreateQueueCommand, SQSClient } from "@aws-sdk/client-sqs";
import { GenericContainer, StartedTestContainer, Wait } from "testcontainers";
import { createApp } from "../src/app";
import { Database } from "../src/db";
import { UserOutboxRepo } from "../src/repo";
import { UserService } from "../src/service";

const hasDocker = spawnSync("docker", ["info"], { stdio: "ignore" }).status === 0;
const describeWithDocker = hasDocker ? describe : describe.skip;

describeWithDocker("Endpoint integration (Postgres + LocalStack)", () => {
  let pgContainer: StartedTestContainer;
  let localstack: StartedTestContainer;
  let pool: Pool;
  let db: Database;
  let repo: UserOutboxRepo;
  let sqsClient: SQSClient;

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

  test("POST /users/:id updates user and creates pending outbox", async () => {
    const service = new UserService(repo);
    const app = createApp(service);
    const userId = randomUUID();

    const res = await request(app)
      .post(`/users/${userId}`)
      .send({ email: "integration@test.dev", status: "active" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });

    const user = await pool.query("SELECT email, status FROM users WHERE id = $1", [userId]);
    expect(user.rows[0]).toEqual({ email: "integration@test.dev", status: "active" });

    const outbox = await pool.query(
      "SELECT topic, status, payload->>'userId' AS user_id FROM outbox ORDER BY id DESC LIMIT 1"
    );

    expect(outbox.rows[0]).toEqual({
      topic: "user.updated",
      status: "pending",
      user_id: userId
    });
  });
});
