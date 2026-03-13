import { PoolClient } from "pg";
import { ServiceRepo, UserService } from "../src/service";

describe("UserService", () => {
  test("calls repo methods in transaction", async () => {
    const txClient = {} as PoolClient;
    const withTransaction: ServiceRepo["withTransaction"] = async (fn) => fn(txClient);
    const upsertUser = jest.fn<ReturnType<ServiceRepo["upsertUser"]>, Parameters<ServiceRepo["upsertUser"]>>(
      async () => undefined
    );
    const insertOutbox = jest.fn<
      ReturnType<ServiceRepo["insertOutbox"]>,
      Parameters<ServiceRepo["insertOutbox"]>
    >(async () => 1);
    const repo: ServiceRepo = { withTransaction, upsertUser, insertOutbox };

    const service = new UserService(repo);

    await service.updateUserAndEnqueue("u1", "a@b.com", "active");

    expect(upsertUser).toHaveBeenCalledWith(txClient, "u1", "a@b.com", "active");
    expect(insertOutbox).toHaveBeenCalledWith(txClient, "user.updated", { userId: "u1" });
  });

  test("does not enqueue outbox when upsert fails", async () => {
    const txClient = {} as PoolClient;
    const withTransaction: ServiceRepo["withTransaction"] = async (fn) => fn(txClient);
    const upsertUser = jest.fn<ReturnType<ServiceRepo["upsertUser"]>, Parameters<ServiceRepo["upsertUser"]>>(
      async () => {
        throw new Error("db error");
      }
    );
    const insertOutbox = jest.fn<
      ReturnType<ServiceRepo["insertOutbox"]>,
      Parameters<ServiceRepo["insertOutbox"]>
    >(async () => 1);
    const repo: ServiceRepo = { withTransaction, upsertUser, insertOutbox };

    const service = new UserService(repo);

    await expect(service.updateUserAndEnqueue("u1", "a@b.com", "active")).rejects.toThrow(
      "db error"
    );
    expect(insertOutbox).not.toHaveBeenCalled();
  });
});
