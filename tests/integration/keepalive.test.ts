import { afterEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/cron/keepalive/route";

const call = (ip: string, auth?: string) =>
  GET(new Request("http://localhost/api/cron/keepalive", { headers: { "x-real-ip": ip, ...(auth ? { authorization: auth } : {}) } }));

describe("daily database check", () => {
  afterEach(() => {
    delete process.env.CRON_SECRET;
  });

  it("queries the database and reveals only up/down", async () => {
    const res = await call("10.9.0.1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it("accepts only signed calls once CRON_SECRET is set", async () => {
    process.env.CRON_SECRET = "s3cret";
    expect((await call("10.9.0.2")).status).toBe(401);
    expect((await call("10.9.0.2", "Bearer s3cret")).status).toBe(200);
  });
});
