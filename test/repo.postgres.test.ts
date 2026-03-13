import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { Pool } from "pg";
import { GenericContainer, StartedTestContainer, Wait } from "testcontainers";
import { Database } from "../src/db";
import { UserOutboxRepo } from "../src/repo";

const hasDocker = spawnSync("docker", ["info"], { stdio: "ignore" }).status === 0;
const describeWithDocker = hasDocker ? describe : describe.skip;

describeWithDocker("UserOutboxRepo with Postgres", () => {
  let container: StartedTestContainer;
  let pool: Pool;
  let db: Database;
  let repo: UserOutboxRepo;

  beforeAll(async () => {
    container = await new GenericContainer("postgres:16-alpine")
      .withEnvironment({
        POSTGRES_USER: "postgres",
        POSTGRES_PASSWORD: "postgres",
        POSTGRES_DB: "app"
      })
      .withExposedPorts(5432)
      .withWaitStrategy(Wait.forLogMessage("database system is ready to accept connections", 2))
      .start();

    pool = new Pool({
      host: container.getHost(),
      port: container.getMappedPort(5432),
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
  });

  afterAll(async () => {
    if (db) {
      await db.close();
    }
    if (container) {
      await container.stop();
    }
  });

  test("upsert user and insert outbox in one transaction", async () => {
    const userId = randomUUID();

    await repo.withTransaction(async (client) => {
      await repo.upsertUser(client, userId, "repo@test.dev", "active");
      await repo.insertOutbox(client, "user.updated", { userId });
    });

    const users = await pool.query("SELECT id, email, status FROM users WHERE id = $1", [userId]);
    expect(users.rows[0]).toEqual({ id: userId, email: "repo@test.dev", status: "active" });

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
