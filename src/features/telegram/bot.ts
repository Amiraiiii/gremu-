import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import { AssistantError, chat, geminiConfigured, type ChatTurn } from "@/features/assistant/gemini";
import { guestToken } from "@/features/orders/service";
import type { Locale } from "@/i18n/config";
import { getDb, schema } from "@/lib/db";
import { formatUZS } from "@/lib/format";
import { limit } from "@/lib/rate-limit";
import { appUrl, sendMessage, tg, type InlineButton } from "@/lib/telegram";

/**
 * Telegram bot: /start opens the shop (Mini App), any text goes to the same AI assistant as the
 * site, /orders lists the chat's orders from the Mini App, /lang switches RU/UZ.
 * Private chats only. Runs on Vercel as a webhook, so it is up whenever the site is.
 */

type TgMessage = {
  message_id: number;
  chat: { id: number; type: string };
  from?: { id: number; first_name?: string; language_code?: string; is_bot?: boolean };
  text?: string;
};
export type TgUpdate = { update_id: number; message?: TgMessage };

const HISTORY_TURNS = 8;

const T = {
  ru: {
    welcome: (name: string) =>
      `Здравствуйте${name ? `, ${name}` : ""}! Это gremu — запчасти для Hyundai и Kia в Узбекистане.\n\n` +
      "🛒 Нажмите «Открыть магазин», чтобы выбрать детали и оформить заказ прямо в Telegram.\n" +
      "🤖 Или просто напишите вопрос — например, «тормозные колодки на Sonata 2020» или номер детали. Ответит AI-помощник.",
    shop: "🛒 Открыть магазин",
    catalog: "📦 Каталог",
    open: "Открыть",
    order: "Открыть заказ",
    noOrders: "Заказов из Telegram пока нет. Откройте магазин и оформите заказ — он появится здесь.",
    ordersTitle: "Ваши заказы:",
    typing: "Секунду, ищу…",
    aiOff: "AI-помощник сейчас недоступен. Откройте магазин или напишите менеджеру через форму на сайте.",
    aiError: "Не получилось ответить. Попробуйте ещё раз через минуту или откройте магазин.",
    slow: "Слишком много сообщений подряд. Подождите пару минут.",
    textOnly: "Я понимаю только текст. Напишите вопрос или номер детали.",
    lang: "Язык: русский. Til: /lang — oʻzbekcha",
    reset: "Начали заново. Чем помочь?",
    id: (id: number) => `ID этого чата: ${id}`,
    status: { new: "новый", confirmed: "подтверждён", processing: "в работе", ready: "готов", shipped: "отправлен", completed: "выполнен", cancelled: "отменён" } as Record<string, string>,
  },
  uz: {
    welcome: (name: string) =>
      `Assalomu alaykum${name ? `, ${name}` : ""}! Bu gremu — Oʻzbekistonda Hyundai va Kia uchun ehtiyot qismlar.\n\n` +
      "🛒 Qismlarni tanlash va buyurtma berish uchun «Doʻkonni ochish» tugmasini bosing.\n" +
      "🤖 Yoki savolingizni yozing — masalan, «Sonata 2020 uchun tormoz kolodkalari» yoki qism raqami. AI-yordamchi javob beradi.",
    shop: "🛒 Doʻkonni ochish",
    catalog: "📦 Katalog",
    open: "Ochish",
    order: "Buyurtmani ochish",
    noOrders: "Telegram orqali buyurtmalar hali yoʻq. Doʻkonni oching va buyurtma bering — u shu yerda koʻrinadi.",
    ordersTitle: "Buyurtmalaringiz:",
    typing: "Bir soniya, qidiryapman…",
    aiOff: "AI-yordamchi hozir mavjud emas. Doʻkonni oching yoki saytdagi shakl orqali menejerga yozing.",
    aiError: "Javob berib boʻlmadi. Bir daqiqadan keyin qayta urinib koʻring yoki doʻkonni oching.",
    slow: "Juda koʻp xabar. Bir-ikki daqiqa kuting.",
    textOnly: "Men faqat matnni tushunaman. Savol yoki qism raqamini yozing.",
    lang: "Til: oʻzbekcha. Язык: /lang — русский",
    reset: "Qaytadan boshladik. Qanday yordam beray?",
    id: (id: number) => `Ushbu chat ID: ${id}`,
    status: { new: "yangi", confirmed: "tasdiqlandi", processing: "jarayonda", ready: "tayyor", shipped: "yuborildi", completed: "bajarildi", cancelled: "bekor qilindi" } as Record<string, string>,
  },
} as const;

const shopButtons = (locale: Locale): InlineButton[][] => [
  [{ text: T[locale].shop, web_app: { url: `${appUrl()}/${locale}` } }],
  [{ text: T[locale].catalog, web_app: { url: `${appUrl()}/${locale}/catalog` } }],
];

async function getChat(chatId: number, fallback: Locale) {
  const db = await getDb();
  const row = await db.query.telegramChats.findFirst({ where: eq(schema.telegramChats.chatId, chatId) });
  if (row) return row;
  const [created] = await db
    .insert(schema.telegramChats)
    .values({ chatId, locale: fallback })
    .onConflictDoNothing()
    .returning();
  return created ?? { chatId, locale: fallback, history: [] as ChatTurn[], updatedAt: new Date() };
}

async function saveChat(chatId: number, patch: { locale?: Locale; history?: ChatTurn[] }) {
  const db = await getDb();
  await db
    .update(schema.telegramChats)
    .set({ ...patch, updatedAt: sql`now()` })
    .where(eq(schema.telegramChats.chatId, chatId));
}

async function listOrders(chatId: number, locale: Locale) {
  const db = await getDb();
  const rows = await db.query.orders.findMany({
    where: eq(schema.orders.telegramChatId, chatId),
    orderBy: [desc(schema.orders.createdAt)],
    limit: 5,
  });
  if (!rows.length) return sendMessage(chatId, T[locale].noOrders, shopButtons(locale));
  const lines = rows.map((o) => `• ${o.orderNumber} — ${T[locale].status[o.status] ?? o.status}, ${formatUZS(o.totalMinor, locale)}`);
  const buttons: InlineButton[][] = rows.map((o) => [
    { text: `${T[locale].order} ${o.orderNumber}`, web_app: { url: `${appUrl()}/${locale}/order/${o.orderNumber}?t=${guestToken(o.id)}` } },
  ]);
  return sendMessage(chatId, `${T[locale].ordersTitle}\n${lines.join("\n")}`, buttons);
}

async function answerWithAI(chatId: number, locale: Locale, history: ChatTurn[], text: string) {
  if (!geminiConfigured()) return sendMessage(chatId, T[locale].aiOff, shopButtons(locale));
  const rl = await limit(`tg-ai:${chatId}`, 20, 10 * 60 * 1000);
  if (!rl.ok) return sendMessage(chatId, T[locale].slow);

  void tg("sendChatAction", { chat_id: chatId, action: "typing" });
  const turns: ChatTurn[] = [...history, { role: "user" as const, text }].slice(-HISTORY_TURNS);
  try {
    const { reply, products } = await chat(locale, turns, null);
    const answer = reply || T[locale].aiError;
    const buttons: InlineButton[][] = products.map((p) => [{ text: `${p.title} — ${T[locale].open}`, web_app: { url: `${appUrl()}${p.url}` } }]);
    buttons.push([{ text: T[locale].shop, web_app: { url: `${appUrl()}/${locale}` } }]);
    await sendMessage(chatId, answer, buttons);
    await saveChat(chatId, { history: [...turns, { role: "model" as const, text: answer }].slice(-HISTORY_TURNS) });
  } catch (e) {
    console.error("[telegram] ai failed", e instanceof AssistantError ? e.kind : (e as Error).message);
    await sendMessage(chatId, T[locale].aiError, shopButtons(locale));
  }
}

export async function handleUpdate(update: TgUpdate): Promise<void> {
  const msg = update.message;
  if (!msg || msg.chat.type !== "private" || msg.from?.is_bot) return;
  const chatId = msg.chat.id;
  const guess: Locale = msg.from?.language_code === "uz" ? "uz" : "ru";
  const state = await getChat(chatId, guess);
  const locale = (state.locale === "uz" ? "uz" : "ru") as Locale;
  const text = msg.text?.trim();

  if (!text) {
    await sendMessage(chatId, T[locale].textOnly);
    return;
  }

  const command = text.startsWith("/") ? text.split(/[\s@]/)[0].toLowerCase() : null;
  switch (command) {
    case "/start":
    case "/shop":
      await saveChat(chatId, { history: [] });
      await sendMessage(chatId, T[locale].welcome(msg.from?.first_name ?? ""), shopButtons(locale));
      return;
    case "/orders":
      await listOrders(chatId, locale);
      return;
    case "/lang": {
      const next: Locale = locale === "ru" ? "uz" : "ru";
      await saveChat(chatId, { locale: next, history: [] });
      await sendMessage(chatId, T[next].lang, shopButtons(next));
      return;
    }
    case "/reset":
      await saveChat(chatId, { history: [] });
      await sendMessage(chatId, T[locale].reset);
      return;
    case "/id":
      await sendMessage(chatId, T[locale].id(chatId));
      return;
  }
  await answerWithAI(chatId, locale, (state.history as ChatTurn[]) ?? [], text.slice(0, 1000));
}

/** Tell the buyer and the managers about a new order (best effort; never throws). */
export async function notifyOrderTelegram(o: {
  orderId: string;
  orderNumber: string;
  totalMinor: number;
  locale: Locale;
  customerName: string;
  customerPhone: string;
  telegramChatId: number | null;
  managerChatIds: number[];
}) {
  const url = `${appUrl()}/${o.locale}/order/${o.orderNumber}?t=${guestToken(o.orderId)}`;
  const total = formatUZS(o.totalMinor, o.locale);
  try {
    if (o.telegramChatId) {
      const text =
        o.locale === "uz"
          ? `✅ Buyurtma ${o.orderNumber} qabul qilindi. Summa: ${total}.\nMenejer tez orada mosligi va yetkazib berishni tasdiqlash uchun bogʻlanadi. Holatni /orders orqali kuzating.`
          : `✅ Заказ ${o.orderNumber} принят. Сумма: ${total}.\nМенеджер скоро свяжется, чтобы подтвердить совместимость и доставку. Статус — командой /orders.`;
      await sendMessage(o.telegramChatId, text, [[{ text: o.locale === "uz" ? "Buyurtmani ochish" : "Открыть заказ", web_app: { url } }]]);
    }
    for (const id of o.managerChatIds) {
      await sendMessage(
        id,
        `🆕 Новый заказ ${o.orderNumber}${o.telegramChatId ? " (из Telegram)" : ""}\nКлиент: ${o.customerName}, ${o.customerPhone}\nСумма: ${formatUZS(o.totalMinor, "ru")}`,
        [[{ text: "Открыть в админке", url: `${appUrl()}/ru/admin/orders/${o.orderNumber}` }]],
      );
    }
  } catch (e) {
    console.error("[telegram] order notify failed", o.orderNumber, (e as Error).message);
  }
}
