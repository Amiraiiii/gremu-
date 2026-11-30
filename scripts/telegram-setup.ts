/**
 * One-time Telegram bot setup (run again after changing APP_URL or the token):
 *   npm run telegram:setup
 * Points the bot's webhook at APP_URL/api/telegram/webhook (signed with TELEGRAM_WEBHOOK_SECRET),
 * puts a "Shop" Mini App button next to the message field, and sets commands and descriptions.
 * Reads APP_URL, TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET from the environment.
 */
const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
const app = process.env.APP_URL?.trim().replace(/\/+$/, "");

async function call(method: string, body: Record<string, unknown>) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as { ok: boolean; description?: string };
  console.log(`${data.ok ? "✓" : "✗"} ${method}${data.ok ? "" : ` — ${data.description}`}`);
  if (!data.ok) process.exitCode = 1;
}

async function main() {
  if (!token || !secret || !app?.startsWith("https://")) {
    console.error("Need TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and an https APP_URL.");
    process.exit(1);
  }
  await call("setWebhook", {
    url: `${app}/api/telegram/webhook`,
    secret_token: secret,
    allowed_updates: ["message"],
    drop_pending_updates: true,
    max_connections: 20,
  });
  await call("setChatMenuButton", { menu_button: { type: "web_app", text: "Магазин", web_app: { url: `${app}/ru` } } });

  const commands = {
    ru: [
      { command: "start", description: "Открыть магазин" },
      { command: "orders", description: "Мои заказы" },
      { command: "lang", description: "Oʻzbekcha / Русский" },
      { command: "reset", description: "Начать разговор с AI заново" },
    ],
    uz: [
      { command: "start", description: "Doʻkonni ochish" },
      { command: "orders", description: "Buyurtmalarim" },
      { command: "lang", description: "Русский / Oʻzbekcha" },
      { command: "reset", description: "AI bilan suhbatni yangidan boshlash" },
    ],
  };
  await call("setMyCommands", { commands: commands.ru });
  await call("setMyCommands", { commands: commands.ru, language_code: "ru" });
  await call("setMyCommands", { commands: commands.uz, language_code: "uz" });

  await call("setMyShortDescription", { short_description: "Запчасти Hyundai и Kia в Узбекистане. Каталог, заказ и AI-помощник." });
  await call("setMyDescription", {
    description:
      "gremu — запчасти для Hyundai и Kia в Узбекистане.\n\n🛒 Каталог и заказ прямо в Telegram\n🤖 AI-помощник подберёт деталь по машине или номеру\n📦 Статус заказов — командой /orders",
  });
  await call("setMyDescription", {
    language_code: "uz",
    description:
      "gremu — Oʻzbekistonda Hyundai va Kia uchun ehtiyot qismlar.\n\n🛒 Katalog va buyurtma bevosita Telegram’da\n🤖 AI-yordamchi qismni avtomobil yoki raqam boʻyicha topadi\n📦 Buyurtmalar holati — /orders",
  });
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});

export {};
