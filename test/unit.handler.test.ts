import request from "supertest";
import { createApp, UserUpdateService } from "../src/app";

describe("POST /users/:id validation", () => {
  test("returns 400 on missing email", async () => {
    const updateUserAndEnqueue = jest.fn<
      ReturnType<UserUpdateService["updateUserAndEnqueue"]>,
      Parameters<UserUpdateService["updateUserAndEnqueue"]>
    >(async () => undefined);
    const service: UserUpdateService = { updateUserAndEnqueue };
    const app = createApp(service);

    const res = await request(app).post("/users/123").send({ status: "active" });

    expect(res.status).toBe(400);
    expect(updateUserAndEnqueue).not.toHaveBeenCalled();
  });

  test("returns 400 on invalid email", async () => {
    const updateUserAndEnqueue = jest.fn<
      ReturnType<UserUpdateService["updateUserAndEnqueue"]>,
      Parameters<UserUpdateService["updateUserAndEnqueue"]>
    >(async () => undefined);
    const service: UserUpdateService = { updateUserAndEnqueue };
    const app = createApp(service);

    const res = await request(app).post("/users/123").send({ email: "bad", status: "active" });

    expect(res.status).toBe(400);
    expect(updateUserAndEnqueue).not.toHaveBeenCalled();
  });

  test("returns 400 on invalid status", async () => {
    const updateUserAndEnqueue = jest.fn<
      ReturnType<UserUpdateService["updateUserAndEnqueue"]>,
      Parameters<UserUpdateService["updateUserAndEnqueue"]>
    >(async () => undefined);
    const service: UserUpdateService = { updateUserAndEnqueue };
    const app = createApp(service);

    const res = await request(app)
      .post("/users/123")
      .send({ email: "x@y.com", status: 123 });

    expect(res.status).toBe(400);
    expect(updateUserAndEnqueue).not.toHaveBeenCalled();
  });

  test("returns 200 on valid request", async () => {
    const updateUserAndEnqueue = jest.fn<
      ReturnType<UserUpdateService["updateUserAndEnqueue"]>,
      Parameters<UserUpdateService["updateUserAndEnqueue"]>
    >(async () => undefined);
    const service: UserUpdateService = { updateUserAndEnqueue };
    const app = createApp(service);

    const res = await request(app)
      .post("/users/123")
      .send({ email: "x@y.com", status: "active" });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(updateUserAndEnqueue).toHaveBeenCalledWith("123", "x@y.com", "active");
  });
});
