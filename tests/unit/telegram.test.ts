import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { appUrl, verifyInitData, webhookSecretOk } from "@/lib/telegram";

const TOKEN = "123456:TEST-token-for-unit-tests";

function sign(fields: Record<string, string>, token = TOKEN): string {
  const check = Object.entries(fields)
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const hash = createHmac("sha256", secret).update(check).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}

describe("Telegram Mini App initData", () => {
  const now = Date.UTC(2026, 10, 30, 12, 0, 0);
  const fresh = String(Math.floor(now / 1000) - 60);
  const user = JSON.stringify({ id: 4242, first_name: "Test" });

  beforeEach(() => {
    process.env.TELEGRAM_BOT_TOKEN = TOKEN;
    process.env.TELEGRAM_WEBHOOK_SECRET = "s3cret-value";
  });
  afterEach(() => {
    delete process.env.TELEGRAM_BOT_TOKEN;
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
  });

  it("accepts data signed for this bot", () => {
    const data = sign({ auth_date: fresh, query_id: "AAE", user });
    expect(verifyInitData(data, 86400, now)?.id).toBe(4242);
  });

  it("rejects a tampered user id", () => {
    const data = sign({ auth_date: fresh, user }).replace("4242", "9999");
    expect(verifyInitData(data, 86400, now)).toBeNull();
  });

  it("rejects data signed by another bot", () => {
    expect(verifyInitData(sign({ auth_date: fresh, user }, "999:other"), 86400, now)).toBeNull();
  });

  it("rejects stale data", () => {
    const old = String(Math.floor(now / 1000) - 3 * 86400);
    expect(verifyInitData(sign({ auth_date: old, user }), 86400, now)).toBeNull();
  });

  it("rejects missing or malformed hashes and works only with a token", () => {
    expect(verifyInitData("auth_date=1&user=%7B%7D", 86400, now)).toBeNull();
    expect(verifyInitData("", 86400, now)).toBeNull();
    const data = sign({ auth_date: fresh, user });
    delete process.env.TELEGRAM_BOT_TOKEN;
    expect(verifyInitData(data, 86400, now)).toBeNull();
  });

  it("checks the webhook secret header exactly", () => {
    expect(webhookSecretOk("s3cret-value")).toBe(true);
    expect(webhookSecretOk("s3cret-valuE")).toBe(false);
    expect(webhookSecretOk(null)).toBe(false);
  });

  it("APP_URL with a stray BOM or spaces still gives a valid https link", () => {
    const prev = process.env.APP_URL;
    process.env.APP_URL = "\uFEFFhttps://gremu-silk.vercel.app/ \n";
    expect(appUrl()).toBe("https://gremu-silk.vercel.app");
    process.env.APP_URL = prev;
  });
});
