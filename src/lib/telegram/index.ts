import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Minimal Telegram Bot API client + Mini App initData verification.
 * Env: TELEGRAM_BOT_TOKEN (required), TELEGRAM_WEBHOOK_SECRET (webhook header check),
 * TELEGRAM_MANAGER_CHAT_IDS (extra chats that get orders/inquiries), TELEGRAM_MANAGER_USERNAMES
 * (managers recognised by username once they press /start; default Amii_rra).
 */

export function botToken(): string | null {
  return process.env.TELEGRAM_BOT_TOKEN?.trim() || null;
}

export function telegramConfigured(): boolean {
  return Boolean(botToken());
}

export function managerChatIds(): number[] {
  return (process.env.TELEGRAM_MANAGER_CHAT_IDS ?? "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isSafeInteger(n) && n !== 0);
}

/** Usernames (without @, case-insensitive) that become manager chats when they press /start. */
export function managerUsernames(): string[] {
  return (process.env.TELEGRAM_MANAGER_USERNAMES ?? "Amii_rra")
    .split(",")
    .map((s) => s.trim().replace(/^@/, "").toLowerCase())
    .filter(Boolean);
}

/** Digits only, so "+998 90 962-00-07" and "998909620007" compare equal. */
export const phoneDigits = (p: string) => p.replace(/\D/g, "");

/** Phones (any format) whose Telegram account becomes a manager after sharing it with the bot. */
export function managerPhones(): string[] {
  return (process.env.TELEGRAM_MANAGER_PHONES ?? "+998909620007")
    .split(",")
    .map((p) => phoneDigits(p))
    .filter((p) => p.length >= 9);
}

/** Public link to write to the manager directly (fallback when nobody is connected to the bot). */
export function managerContactUrl(): string {
  const first = (process.env.TELEGRAM_MANAGER_USERNAMES ?? "Amii_rra").split(",")[0].trim().replace(/^@/, "");
  return `https://t.me/${first || "Amii_rra"}`;
}

export function appUrl(): string {
  // trim() also drops a stray BOM (U+FEFF) that some env tooling prepends.
  return (process.env.APP_URL?.trim() || "http://localhost:3000").replace(/\/+$/, "");
}

export type InlineButton = { text: string; url?: string; web_app?: { url: string }; callback_data?: string };

export async function tg<T = unknown>(method: string, body: Record<string, unknown>): Promise<T | null> {
  const token = botToken();
  if (!token) return null;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const data = (await res.json().catch(() => null)) as { ok: boolean; result?: T; description?: string } | null;
    if (!data?.ok) {
      console.warn(`[telegram] ${method} failed:`, data?.description ?? res.status);
      return null;
    }
    return data.result ?? null;
  } catch (e) {
    console.warn(`[telegram] ${method} error:`, (e as Error).message);
    return null;
  }
}

/** Plain text (no parse_mode, so nothing needs escaping), cut to Telegram's 4096-char limit. */
export function sendMessage(chatId: number, text: string, buttons?: InlineButton[][]) {
  return tg("sendMessage", {
    chat_id: chatId,
    text: text.length > 4000 ? `${text.slice(0, 3990)}…` : text,
    link_preview_options: { is_disabled: true },
    ...(buttons?.length ? { reply_markup: { inline_keyboard: buttons } } : {}),
  });
}

export type TelegramUser = { id: number; first_name?: string; last_name?: string; username?: string; language_code?: string };

/**
 * Verify Mini App `initData` (https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app).
 * Returns the Telegram user only if the signature matches this bot and the data is fresh.
 */
export function verifyInitData(initData: string, maxAgeSeconds = 24 * 60 * 60, now = Date.now()): TelegramUser | null {
  const token = botToken();
  if (!token || !initData || initData.length > 4096) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) return null;
  params.delete("hash");
  const check = [...params.entries()]
    .map(([k, v]) => `${k}=${v}`)
    .sort()
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const expected = createHmac("sha256", secret).update(check).digest();
  const given = Buffer.from(hash, "hex");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;

  const authDate = Number(params.get("auth_date"));
  if (!Number.isFinite(authDate) || now / 1000 - authDate > maxAgeSeconds) return null;
  try {
    const user = JSON.parse(params.get("user") ?? "null") as TelegramUser | null;
    return user && Number.isSafeInteger(user.id) ? user : null;
  } catch {
    return null;
  }
}

/** Constant-time compare for the webhook secret header. */
export function webhookSecretOk(header: string | null): boolean {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!secret || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}
