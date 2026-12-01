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
    allowed_updates: ["message", "callback_query"],
    drop_pending_updates: true,
    max_connections: 20,
  });
  await call("setChatMenuButton", { menu_button: { type: "web_app", text: "Магазин", web_app: { url: `${app}/ru` } } });

  const commands = {
    ru: [
      { command: "menu", description: "Показать кнопки меню" },
      { command: "start", description: "Начать сначала" },
      { command: "shop", description: "Магазин" },
      { command: "orders", description: "Мои заказы" },
      { command: "manager", description: "Написать менеджеру" },
      { command: "ai", description: "Вопрос AI-помощнику" },
      { command: "info", description: "Доставка и оплата" },
      { command: "lang", description: "Oʻzbekcha / Русский" },
      { command: "help", description: "Помощь" },
    ],
    uz: [
      { command: "menu", description: "Menyu tugmalari" },
      { command: "start", description: "Boshidan boshlash" },
      { command: "shop", description: "Doʻkon" },
      { command: "orders", description: "Buyurtmalarim" },
      { command: "manager", description: "Menejerga yozish" },
      { command: "ai", description: "AI-yordamchiga savol" },
      { command: "info", description: "Yetkazish va toʻlov" },
      { command: "lang", description: "Русский / Oʻzbekcha" },
      { command: "help", description: "Yordam" },
    ],
  };
  await call("setMyCommands", { commands: commands.ru });
  await call("setMyCommands", { commands: commands.ru, language_code: "ru" });
  await call("setMyCommands", { commands: commands.uz, language_code: "uz" });

  await call("setMyShortDescription", { short_description: "Запчасти Hyundai и Kia в Узбекистане. Каталог, заказ и AI-помощник." });
  await call("setMyDescription", {
    description:
      "gremu — запчасти для Hyundai и Kia в Узбекистане.\n\n🛒 Каталог и заказ прямо в Telegram\n🤖 AI-помощник подберёт деталь по машине или номеру\n📦 Статус заказов — «Мои заказы»\n👨‍💼 Живой менеджер — кнопка «Менеджер»",
  });
  await call("setMyDescription", {
    language_code: "uz",
    description:
      "gremu — Oʻzbekistonda Hyundai va Kia uchun ehtiyot qismlar.\n\n🛒 Katalog va buyurtma bevosita Telegram’da\n🤖 AI-yordamchi qismni avtomobil yoki raqam boʻyicha topadi\n📦 Buyurtmalar holati — «Buyurtmalarim»\n👨‍💼 Jonli menejer — «Menejer» tugmasi",
  });
}

main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});

export {};
