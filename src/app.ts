import express, { Request, Response } from "express";

export interface UserUpdateService {
  updateUserAndEnqueue(id: string, email: string, status: string): Promise<void>;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function createApp(service: UserUpdateService): express.Express {
  const app = express();
  app.use(express.json());

  app.post("/users/:id", async (req: Request, res: Response) => {
    const { id } = req.params;
    const { email, status } = req.body ?? {};

    if (!isNonEmptyString(email) || !isValidEmail(email) || !isNonEmptyString(status)) {
      return res.status(400).json({ error: "Invalid email/status" });
    }

    try {
      await service.updateUserAndEnqueue(id, email, status);
      return res.status(200).json({ ok: true });
    } catch (_error) {
      return res.status(500).json({ error: "Internal error" });
    }
  });

  return app;
}
