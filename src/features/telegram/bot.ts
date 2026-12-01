import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { AssistantError, chat, geminiConfigured, type ChatImage, type ChatTurn } from "@/features/assistant/gemini";
import { guestToken } from "@/features/orders/service";
import type { Locale } from "@/i18n/config";
import { INFO_SLUGS, PENDING_LABEL, getInfoPage, type InfoSlug } from "@/content/info-pages";
import { getDb, schema } from "@/lib/db";
import { formatUZS } from "@/lib/format";
import { limit } from "@/lib/rate-limit";
import { appUrl, managerChatIds, managerContactUrl, managerPhones, managerUsernames, phoneDigits, sendMessage, tg, type InlineButton } from "@/lib/telegram";
import { SHOP_CONTACTS } from "@/config/shop";
import {
  askedText,
  customerCancel,
  customerOrderCard,
  customerOrderList,
  managerNewOrder,
  managerOrderCard,
  managerOrderList,
  managerSetStatus,
  managerWritePrompt,
  noManagerText,
  orderQuestionHeader,
} from "./orders";

/**
 * Telegram bot (webhook on Vercel, so it is up whenever the site is):
 *  - a persistent menu: shop (Mini App), my orders, ask AI, manager, delivery & payment, language;
 *  - AI mode: text goes to the same assistant as the site, with a short per-chat memory;
 *  - manager mode: the client's messages (text, photos, files, voice) are relayed to the managers;
 *    a manager answers with Telegram's Reply and the answer goes back to that client;
 *  - managers are recognised by username (TELEGRAM_MANAGER_USERNAMES) once they press /start,
 *    and also get every new order and website inquiry.
 * Private chats only.
 */

type TgUser = { id: number; first_name?: string; last_name?: string; username?: string; language_code?: string; is_bot?: boolean };
type TgMessage = {
  message_id: number;
  chat: { id: number; type: string };
  from?: TgUser;
  text?: string;
  caption?: string;
  photo?: { file_id: string; width: number; height: number; file_size?: number }[];
  document?: unknown;
  voice?: unknown;
  video?: unknown;
  contact?: { phone_number: string; first_name?: string; user_id?: number };
  location?: unknown;
  reply_to_message?: { message_id: number };
};
type TgCallback = { id: string; from: TgUser; data?: string; message?: { message_id: number; chat: { id: number; type: string } } };
export type TgUpdate = { update_id: number; message?: TgMessage; callback_query?: TgCallback };

type Chat = typeof schema.telegramChats.$inferSelect;
const HISTORY_TURNS = 8;

const T = {
  ru: {
    menu: { shop: "🛒 Магазин", orders: "📦 Мои заказы", ai: "🤖 Спросить AI", manager: "👨‍💼 Менеджер", info: "ℹ️ Доставка и оплата", lang: "🌐 Oʻzbekcha" },
    welcome: (name: string) =>
      `Здравствуйте${name ? `, ${name}` : ""}! Это gremu — запчасти для Hyundai и Kia в Узбекистане.\n\n` +
      "🛒 «Магазин» — каталог и заказ прямо в Telegram.\n" +
      "🤖 Напишите вопрос — например, «колодки на Sonata 2020» или номер детали. Ответит AI-помощник.\n" +
      "👨‍💼 «Менеджер» — живой человек, если нужна помощь.",
    shopText: "Откройте магазин — каталог, корзина и оформление заказа:",
    shopOpen: "🛒 Открыть магазин",
    catalog: "📦 Каталог",
    open: "Открыть",
    order: "Открыть заказ",
    noOrders: "Заказов из Telegram пока нет. Откройте магазин и оформите заказ — он появится здесь.",
    ordersTitle: "Ваши заказы:",
    aiMode: "🤖 Пишите вопрос — отвечает AI-помощник. Укажите марку, модель, год и двигатель или номер детали.",
    aiOff: "AI-помощник сейчас недоступен. Нажмите «👨‍💼 Менеджер» — вам ответит человек.",
    aiError: "AI-помощник не смог ответить. Попробуйте ещё раз или нажмите «👨‍💼 Менеджер».",
    askManager: "👨‍💼 Связаться с менеджером",
    slow: "Слишком много сообщений подряд. Подождите пару минут.",
    managerOn:
      "👨‍💼 Вы пишете менеджеру. Опишите вопрос, пришлите фото детали, номер или VIN — всё передам, ответ придёт сюда.\n\nВернуться к AI — «🤖 Спросить AI».",
    managerOff: "Менеджер пока не подключён к боту. Напишите ему напрямую:",
    direct: "✉️ Написать менеджеру напрямую",
    sent: "✅ Передал менеджеру. Ответ придёт сюда.",
    fromManager: "👨‍💼 Менеджер:",
    info: "Доставка, оплата, возврат и ответы на частые вопросы:",
    infoButtons: { delivery: "🚚 Доставка", payment: "💳 Оплата", returns: "↩️ Возврат", faq: "❓ Вопросы", contact: "📞 Контакты" },
    textOnly: "Напишите вопрос текстом или пришлите фото детали — AI попробует её найти. Или нажмите «👨‍💼 Менеджер».",
    lang: "Язык: русский.",
    reset: "Начали заново. Чем помочь?",
    id: (id: number) => `ID этого чата: ${id}`,
    help:
      "Команды:\n/start — меню\n/shop — магазин\n/orders — мои заказы\n/manager — написать менеджеру\n/ai — вопрос AI-помощнику\n/lang — Oʻzbekcha\n/reset — начать разговор с AI заново",
    status: { new: "новый", confirmed: "подтверждён", processing: "в работе", ready: "готов", shipped: "отправлен", completed: "выполнен", cancelled: "отменён" } as Record<string, string>,
  },
  uz: {
    menu: { shop: "🛒 Doʻkon", orders: "📦 Buyurtmalarim", ai: "🤖 AI’dan soʻrash", manager: "👨‍💼 Menejer", info: "ℹ️ Yetkazish va toʻlov", lang: "🌐 Русский" },
    welcome: (name: string) =>
      `Assalomu alaykum${name ? `, ${name}` : ""}! Bu gremu — Oʻzbekistonda Hyundai va Kia uchun ehtiyot qismlar.\n\n` +
      "🛒 «Doʻkon» — katalog va buyurtma bevosita Telegram’da.\n" +
      "🤖 Savol yozing — masalan, «Sonata 2020 uchun kolodka» yoki qism raqami. AI-yordamchi javob beradi.\n" +
      "👨‍💼 «Menejer» — yordam kerak boʻlsa, jonli inson.",
    shopText: "Doʻkonni oching — katalog, savat va buyurtma:",
    shopOpen: "🛒 Doʻkonni ochish",
    catalog: "📦 Katalog",
    open: "Ochish",
    order: "Buyurtmani ochish",
    noOrders: "Telegram orqali buyurtmalar hali yoʻq. Doʻkonni oching va buyurtma bering — u shu yerda koʻrinadi.",
    ordersTitle: "Buyurtmalaringiz:",
    aiMode: "🤖 Savolingizni yozing — AI-yordamchi javob beradi. Marka, model, yil va dvigatel yoki qism raqamini koʻrsating.",
    aiOff: "AI-yordamchi hozir mavjud emas. «👨‍💼 Menejer» tugmasini bosing — sizga inson javob beradi.",
    aiError: "AI-yordamchi javob bera olmadi. Qayta urinib koʻring yoki «👨‍💼 Menejer» tugmasini bosing.",
    askManager: "👨‍💼 Menejer bilan bogʻlanish",
    slow: "Juda koʻp xabar. Bir-ikki daqiqa kuting.",
    managerOn:
      "👨‍💼 Siz menejerga yozyapsiz. Savolingizni yozing, qism fotosi, raqami yoki VIN yuboring — hammasini yetkazaman, javob shu yerga keladi.\n\nAI’ga qaytish — «🤖 AI’dan soʻrash».",
    managerOff: "Menejer hali botga ulanmagan. Unga toʻgʻridan-toʻgʻri yozing:",
    direct: "✉️ Menejerga toʻgʻridan-toʻgʻri yozish",
    sent: "✅ Menejerga yetkazdim. Javob shu yerga keladi.",
    fromManager: "👨‍💼 Menejer:",
    info: "Yetkazib berish, toʻlov, qaytarish va koʻp beriladigan savollar:",
    infoButtons: { delivery: "🚚 Yetkazish", payment: "💳 Toʻlov", returns: "↩️ Qaytarish", faq: "❓ Savollar", contact: "📞 Aloqa" },
    textOnly: "Savolni matn bilan yozing yoki qism fotosini yuboring — AI uni topishga harakat qiladi. Yoki «👨‍💼 Menejer»ni bosing.",
    lang: "Til: oʻzbekcha.",
    reset: "Qaytadan boshladik. Qanday yordam beray?",
    id: (id: number) => `Ushbu chat ID: ${id}`,
    help:
      "Buyruqlar:\n/start — menyu\n/shop — doʻkon\n/orders — buyurtmalarim\n/manager — menejerga yozish\n/ai — AI-yordamchiga savol\n/lang — Русский\n/reset — AI bilan suhbatni yangidan boshlash",
    status: { new: "yangi", confirmed: "tasdiqlandi", processing: "jarayonda", ready: "tayyor", shipped: "yuborildi", completed: "bajarildi", cancelled: "bekor qilindi" } as Record<string, string>,
  },
} as const;

type Action = keyof (typeof T)["ru"]["menu"] | "m_new" | "m_active";
const MANAGER_MENU = { m_new: "📋 Новые заказы", m_active: "📦 В работе" } as const;
/** Button text without emoji/punctuation, lowercase: "📋 Новые заказы" and "новые заказы" match. */
const norm = (s: string) => s.replace(/[^\p{L}\p{N}\s]/gu, "").replace(/\s+/g, " ").trim().toLowerCase();
/** Menu label (either language, plus the manager buttons) → action. */
const MENU_RAW = new Map<string, Action>([
  ...(["ru", "uz"] as const).flatMap((l) => (Object.entries(T[l].menu) as [Action, string][]).map(([a, label]) => [label, a] as [string, Action])),
  ...(Object.entries(MANAGER_MENU) as [Action, string][]).map(([a, label]) => [label, a] as [string, Action]),
]);
const MENU = new Map<string, Action>([...MENU_RAW].map(([label, a]) => [norm(label), a]));
/** Short typed words that also open a menu item. */
const WORDS: Record<string, Action> = {
  меню: "shop", магазин: "shop", каталог: "shop", заказы: "orders", "мои заказы": "orders", менеджер: "manager", оператор: "manager",
  "новые": "m_new", "новые заказы": "m_new", "в работе": "m_active", "активные заказы": "m_active", "заказы в работе": "m_active",
  "doʻkon": "shop", buyurtmalarim: "orders", menejer: "manager",
};
const menuAction = (text: string): Action | undefined => {
  const n = norm(text);
  return MENU.get(n) ?? WORDS[n];
};

const url = (locale: Locale, path = "") => `${appUrl()}/${locale}${path}`;
const ORDER_NO = /\bGR-\d{6}-[A-Z0-9]{4}\b/i;

/** The persistent keyboard under the message field (managers get order buttons on top). */
function menuKeyboard(locale: Locale, manager = false) {
  const m = T[locale].menu;
  return {
    keyboard: [
      ...(manager ? [[{ text: MANAGER_MENU.m_new }, { text: MANAGER_MENU.m_active }]] : []),
      [{ text: m.shop, web_app: { url: url(locale) } }, { text: m.orders }],
      [{ text: m.ai }, { text: m.manager }],
      [{ text: m.info }, { text: m.lang }],
    ],
    resize_keyboard: true,
    is_persistent: true,
  };
}

const say = (chatId: number, text: string, locale: Locale, manager = false) =>
  tg("sendMessage", { chat_id: chatId, text, reply_markup: menuKeyboard(locale, manager), link_preview_options: { is_disabled: true } });

/** Send a header to every manager and remember it, so a Reply to it reaches this client. */
async function relayHeader(clientChatId: number, text: string): Promise<boolean> {
  const managers = await allManagerChatIds();
  if (!managers.length) return false;
  const db = await getDb();
  for (const m of managers) {
    const sent = await tg<{ message_id: number }>("sendMessage", { chat_id: m, text });
    if (sent) {
      await db.insert(schema.telegramRelays).values({ managerChatId: m, managerMessageId: sent.message_id, clientChatId }).onConflictDoNothing();
    }
  }
  return true;
}

const directButton = (locale: Locale): InlineButton[] => [{ text: T[locale].direct, url: managerContactUrl() }];

// ---------- state

/** Manager if the username is listed, or the phone this user shared with the bot is a manager phone. */
function managerBy(username: string | undefined, phone: string | null | undefined): boolean {
  if (managerUsernames().includes((username ?? "").toLowerCase())) return true;
  return Boolean(phone && managerPhones().includes(phone));
}

async function loadChat(from: TgUser, chatId: number, sharedPhone?: string): Promise<Chat> {
  const db = await getDb();
  const existing = await db.query.telegramChats.findFirst({ where: eq(schema.telegramChats.chatId, chatId) });
  const phone = sharedPhone ?? existing?.phone ?? null;
  // Re-evaluated on every message: removing a username/phone from the lists demotes the chat.
  const role = managerBy(from.username, phone) ? "manager" : "customer";
  const guess: Locale = from.language_code === "uz" ? "uz" : "ru";
  const [row] = await db
    .insert(schema.telegramChats)
    .values({ chatId, locale: guess, username: from.username ?? null, firstName: from.first_name ?? null, phone, role })
    .onConflictDoUpdate({
      target: schema.telegramChats.chatId,
      set: { username: from.username ?? null, firstName: from.first_name ?? null, phone, role, updatedAt: sql`now()` },
    })
    .returning();
  return row;
}

/** Keyboard with one button that shares the user's own phone with the bot. */
const sharePhoneKeyboard = (locale: Locale) => ({
  keyboard: [[{ text: locale === "uz" ? "📱 Raqamni yuborish" : "📱 Отправить мой номер", request_contact: true }]],
  resize_keyboard: true,
  one_time_keyboard: true,
});

async function saveChat(chatId: number, patch: Partial<Pick<Chat, "locale" | "history" | "mode">>) {
  const db = await getDb();
  await db
    .update(schema.telegramChats)
    .set({ ...patch, updatedAt: sql`now()` })
    .where(eq(schema.telegramChats.chatId, chatId));
}

/** Manager chats: from TELEGRAM_MANAGER_CHAT_IDS plus managers who pressed /start. */
/**
 * Manager chats in delivery order: managers who signed in with a manager phone first (the shop's
 * manager), then managers recognised by username (the owner), then TELEGRAM_MANAGER_CHAT_IDS.
 * Everyone gets every client message, order and inquiry — only the order differs.
 */
export async function allManagerChatIds(): Promise<number[]> {
  const byPhone: number[] = [];
  const byName: number[] = [];
  try {
    const db = await getDb();
    const rows = await db
      .select({ id: schema.telegramChats.chatId, phone: schema.telegramChats.phone })
      .from(schema.telegramChats)
      .where(eq(schema.telegramChats.role, "manager"))
      .orderBy(schema.telegramChats.chatId);
    const phones = managerPhones();
    for (const r of rows) (r.phone && phones.includes(r.phone) ? byPhone : byName).push(r.id);
  } catch (e) {
    console.warn("[telegram] manager lookup failed", (e as Error).message);
  }
  return [...new Set([...byPhone, ...byName, ...managerChatIds()])];
}

// ---------- customer actions

async function showShop(chatId: number, locale: Locale) {
  await sendMessage(chatId, T[locale].shopText, [
    [{ text: T[locale].shopOpen, web_app: { url: url(locale) } }],
    [{ text: T[locale].catalog, web_app: { url: url(locale, "/catalog") } }],
  ]);
}

/** Info menu: every button answers right in the chat (the message is replaced), no website. */
function infoMenu(locale: Locale): InlineButton[][] {
  const b = T[locale].infoButtons;
  return [
    [{ text: b.delivery, callback_data: "i:delivery" }, { text: b.payment, callback_data: "i:payment" }],
    [{ text: b.returns, callback_data: "i:returns" }, { text: b.faq, callback_data: "i:faq" }],
    [{ text: b.contact, callback_data: "i:contact" }],
    [{ text: T[locale].askManager, callback_data: "manager" }],
  ];
}

async function edit(chatId: number, text: string, buttons: InlineButton[][], editId?: number) {
  if (editId) {
    const ok = await tg("editMessageText", { chat_id: chatId, message_id: editId, text, reply_markup: { inline_keyboard: buttons }, link_preview_options: { is_disabled: true } });
    if (ok) return;
  }
  await sendMessage(chatId, text, buttons);
}

async function showInfo(chatId: number, locale: Locale, editId?: number) {
  await edit(chatId, T[locale].info, infoMenu(locale), editId);
}

/** One info page as a chat message, from the same content as the website pages. */
async function showInfoPage(chatId: number, locale: Locale, slug: string, editId?: number) {
  const back: InlineButton[] = [{ text: locale === "uz" ? "⬅️ Orqaga" : "⬅️ Назад", callback_data: "i" }];
  if (slug === "contact") {
    const text =
      locale === "uz"
        ? `📞 Aloqa\n\nMenejer telefoni: ${SHOP_CONTACTS.managerPhone}\nMenejer Telegram’da: @${SHOP_CONTACTS.managerTelegram}\n\nSavolingizni shu yerda yozing — «👨‍💼 Menejer» tugmasini bosing, javob shu chatga keladi.`
        : `📞 Контакты\n\nТелефон менеджера: ${SHOP_CONTACTS.managerPhone}\nМенеджер в Telegram: @${SHOP_CONTACTS.managerTelegram}\n\nНапишите вопрос прямо здесь — нажмите «👨‍💼 Менеджер», ответ придёт в этот чат.`;
    await edit(chatId, text, [[{ text: T[locale].askManager, callback_data: "manager" }], directButton(locale), back], editId);
    return;
  }
  if (!(INFO_SLUGS as readonly string[]).includes(slug)) return showInfo(chatId, locale, editId);
  const page = getInfoPage(locale, slug as InfoSlug);
  const icon: Record<string, string> = { delivery: "🚚", payment: "💳", returns: "↩️", faq: "❓", privacy: "🔒" };
  const parts = [`${icon[slug] ?? "ℹ️"} ${page.title}`, page.lead];
  for (const s of page.sections) {
    parts.push(`${slug === "faq" ? "❔" : "▪️"} ${s.heading}${s.pending ? ` (${PENDING_LABEL[locale].toLowerCase()})` : ""}\n${s.body.join("\n")}`);
  }
  await edit(chatId, parts.join("\n\n").slice(0, 3900), [[{ text: T[locale].askManager, callback_data: "manager" }], back], editId);
}

async function enterManagerMode(chatId: number, locale: Locale) {
  if (!(await allManagerChatIds()).length) {
    await sendMessage(chatId, T[locale].managerOff, [directButton(locale)]);
    return;
  }
  await saveChat(chatId, { mode: "manager" });
  await say(chatId, T[locale].managerOn, locale);
}

/** Download a Telegram photo (the largest size up to ~1280 px) as base64 for the AI. */
async function photoForAI(photo: NonNullable<TgMessage["photo"]>): Promise<ChatImage | null> {
  const sizes = [...photo].sort((a, b) => a.width - b.width);
  const pick = [...sizes].reverse().find((p) => Math.max(p.width, p.height) <= 1280) ?? sizes[0];
  if (!pick || (pick.file_size ?? 0) > 5_000_000) return null;
  const file = await tg<{ file_path?: string }>("getFile", { file_id: pick.file_id });
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!file?.file_path || !token) return null;
  try {
    const res = await fetch(`https://api.telegram.org/file/bot${token}/${file.file_path}`, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 5_000_000) return null;
    return { mimeType: "image/jpeg", data: buf.toString("base64") };
  } catch {
    return null;
  }
}

async function answerWithAI(chat_: Chat, locale: Locale, text: string, image?: ChatImage) {
  const chatId = chat_.chatId;
  const managerBtn: InlineButton[] = [{ text: T[locale].askManager, callback_data: "manager" }];
  if (!geminiConfigured()) {
    await sendMessage(chatId, T[locale].aiOff, [managerBtn]);
    return;
  }
  if (!(await limit(`tg-ai:${chatId}`, 20, 10 * 60 * 1000)).ok) {
    await sendMessage(chatId, T[locale].slow);
    return;
  }
  void tg("sendChatAction", { chat_id: chatId, action: "typing" });
  const turns: ChatTurn[] = [...((chat_.history as ChatTurn[]) ?? []), { role: "user" as const, text }].slice(-HISTORY_TURNS);
  try {
    // The photo goes with this question only; the stored history keeps the text.
    const ask = image ? [...turns.slice(0, -1), { ...turns[turns.length - 1], image }] : turns;
    const { reply, products } = await chat(locale, ask, null, "telegram");
    const answer = reply || T[locale].aiError;
    const buttons: InlineButton[][] = products.map((p) => [{ text: `${p.title} — ${T[locale].open}`, web_app: { url: `${appUrl()}${p.url}` } }]);
    buttons.push(managerBtn);
    await sendMessage(chatId, answer, buttons);
    await saveChat(chatId, { history: [...turns, { role: "model" as const, text: answer }].slice(-HISTORY_TURNS) });
  } catch (e) {
    console.error("[telegram] ai failed", e instanceof AssistantError ? e.kind : (e as Error).message);
    await sendMessage(chatId, T[locale].aiError, [managerBtn]);
  }
}

/** Client → managers: a header with who is writing, then the message itself (any type). */
async function relayToManagers(msg: TgMessage, chat_: Chat, locale: Locale) {
  const managers = await allManagerChatIds();
  if (!managers.length) {
    await saveChat(chat_.chatId, { mode: "ai" });
    await sendMessage(chat_.chatId, T[locale].managerOff, [directButton(locale)]);
    return;
  }
  const from = msg.from!;
  const who = [from.first_name, from.last_name].filter(Boolean).join(" ") || "Клиент";
  const header = `💬 ${who}${from.username ? ` (@${from.username})` : ""} · ${locale.toUpperCase()}\nОтветьте на это сообщение (Reply), чтобы написать клиенту.`;
  const db = await getDb();
  for (const m of managers) {
    const ids: number[] = [];
    if (msg.text) {
      const sent = await tg<{ message_id: number }>("sendMessage", { chat_id: m, text: `${header}\n\n${msg.text}` });
      if (sent) ids.push(sent.message_id);
    } else {
      const head = await tg<{ message_id: number }>("sendMessage", { chat_id: m, text: header });
      if (head) ids.push(head.message_id);
      const copy = await tg<{ message_id: number }>("copyMessage", { chat_id: m, from_chat_id: chat_.chatId, message_id: msg.message_id });
      if (copy) ids.push(copy.message_id);
    }
    if (ids.length) {
      await db
        .insert(schema.telegramRelays)
        .values(ids.map((id) => ({ managerChatId: m, managerMessageId: id, clientChatId: chat_.chatId })))
        .onConflictDoNothing();
    }
  }
  // Acknowledge once in a while, not after every single message.
  if ((await limit(`tg-ack:${chat_.chatId}`, 1, 5 * 60 * 1000)).ok) await sendMessage(chat_.chatId, T[locale].sent);
}

// ---------- manager side

/** A manager's Reply to a relayed message goes back to that client. Returns false if not a relay. */
async function relayToClient(msg: TgMessage): Promise<boolean> {
  const replyTo = msg.reply_to_message?.message_id;
  if (!replyTo) return false;
  const db = await getDb();
  const relay = await db.query.telegramRelays.findFirst({
    where: and(eq(schema.telegramRelays.managerChatId, msg.chat.id), eq(schema.telegramRelays.managerMessageId, replyTo)),
  });
  if (!relay) return false;
  const client = await db.query.telegramChats.findFirst({ where: eq(schema.telegramChats.chatId, relay.clientChatId) });
  const locale: Locale = client?.locale === "uz" ? "uz" : "ru";
  let ok: unknown;
  if (msg.text) ok = await sendMessage(relay.clientChatId, `${T[locale].fromManager} ${msg.text}`);
  else {
    await sendMessage(relay.clientChatId, T[locale].fromManager);
    ok = await tg("copyMessage", { chat_id: relay.clientChatId, from_chat_id: msg.chat.id, message_id: msg.message_id });
  }
  await tg("setMessageReaction", { chat_id: msg.chat.id, message_id: msg.message_id, reaction: [{ type: "emoji", emoji: ok ? "👍" : "🤷" }] });
  if (!ok) {
    await sendMessage(msg.chat.id, "Не удалось доставить: клиент, возможно, остановил бота.");
    return true;
  }
  // Let the other managers know this client has been answered, so nobody replies twice.
  const author = msg.from?.first_name || (msg.from?.username ? `@${msg.from.username}` : "Менеджер");
  const who = client?.firstName || (client?.username ? `@${client.username}` : "клиенту");
  const preview = msg.text ? `: ${msg.text.slice(0, 300)}` : " (фото/файл)";
  for (const m of await allManagerChatIds()) {
    if (m === msg.chat.id) continue;
    const sent = await tg<{ message_id: number }>("sendMessage", { chat_id: m, text: `↪️ ${author} ответил(а) ${who}${preview}` });
    // A Reply to this notice also reaches the same client.
    if (sent) {
      await db
        .insert(schema.telegramRelays)
        .values({ managerChatId: m, managerMessageId: sent.message_id, clientChatId: relay.clientChatId })
        .onConflictDoNothing();
    }
  }
  return true;
}

const MANAGER_HELP =
  "✅ Вы подключены как менеджер gremu.\n\n" +
  "Сюда приходят: вопросы клиентов из бота, обращения с сайта и новые заказы — с кнопками статуса.\n" +
  "📋 «Новые заказы» и 📦 «В работе» — списки заказов; номер заказа (GR-…) можно просто прислать.\n" +
  "Чтобы ответить клиенту — нажмите на его сообщение и выберите «Ответить» (Reply). Можно отправлять текст, фото и файлы.";

// ---------- entry points

export async function handleUpdate(update: TgUpdate): Promise<void> {
  if (update.callback_query) return handleCallback(update.callback_query);
  const msg = update.message;
  if (!msg?.from || msg.chat.type !== "private" || msg.from.is_bot) return;
  const chatId = msg.chat.id;
  // The user's OWN contact (not a forwarded one) is a verified phone from Telegram.
  const ownPhone = msg.contact && msg.contact.user_id === msg.from.id ? phoneDigits(msg.contact.phone_number) : undefined;
  const wasManager = (await getDb().then((db) => db.query.telegramChats.findFirst({ where: eq(schema.telegramChats.chatId, chatId) })))?.role === "manager";
  const state = await loadChat(msg.from, chatId, ownPhone);
  const locale: Locale = state.locale === "uz" ? "uz" : "ru";
  const text = msg.text?.trim() ?? "";
  const isManager = state.role === "manager" || managerChatIds().includes(chatId);

  if (ownPhone && isManager && !wasManager) {
    await saveChat(chatId, { mode: "ai" });
    await say(chatId, `✅ Номер подтверждён.\n\n${MANAGER_HELP}`, locale, true);
    return;
  }
  if (ownPhone && state.mode !== "manager") {
    await say(chatId, locale === "uz" ? "✅ Raqam saqlandi." : "✅ Номер сохранён.", locale, isManager);
    return;
  }

  // Managers: Reply = answer to a client.
  if (isManager && (await relayToClient(msg))) return;

  const command = text.startsWith("/") ? text.split(/[\s@]/)[0].toLowerCase() : null;
  const action = command ? null : menuAction(text);

  // Deep link t.me/<bot>?start=login (for managers without a username): open straight at /login.
  const startArg = command === "/start" ? text.split(/\s+/)[1] : undefined;
  switch (startArg === "login" ? "/login" : (command ?? action)) {
    case "/start":
      await saveChat(chatId, { history: [], mode: "ai" });
      await say(chatId, T[locale].welcome(msg.from.first_name ?? ""), locale, isManager);
      if (isManager) await say(chatId, MANAGER_HELP, locale, true);
      else await showShop(chatId, locale);
      return;
    case "/shop":
    case "shop":
      await showShop(chatId, locale);
      return;
    case "/orders":
    case "orders":
      await customerOrderList(chatId, locale);
      return;
    case "/new":
    case "m_new":
      if (isManager) await managerOrderList(chatId, "new");
      return;
    case "/active":
    case "m_active":
      if (isManager) await managerOrderList(chatId, "active");
      return;
    case "/info":
    case "info":
      await showInfo(chatId, locale);
      return;
    case "/manager":
    case "manager":
      await enterManagerMode(chatId, locale);
      return;
    case "/ai":
    case "ai":
      await saveChat(chatId, { mode: "ai" });
      await say(chatId, T[locale].aiMode, locale, isManager);
      return;
    case "/lang":
    case "lang": {
      const next: Locale = locale === "ru" ? "uz" : "ru";
      await saveChat(chatId, { locale: next, history: [] });
      await say(chatId, T[next].lang, next, isManager);
      return;
    }
    case "/reset":
      await saveChat(chatId, { history: [], mode: "ai" });
      await say(chatId, T[locale].reset, locale, isManager);
      return;
    case "/login":
      if (isManager) await say(chatId, MANAGER_HELP, locale, true);
      else
        await tg("sendMessage", {
          chat_id: chatId,
          text:
            locale === "uz"
              ? "Menejer sifatida kirish uchun telefon raqamingizni yuboring (pastdagi tugma). Raqam roʻyxatda boʻlsa, buyurtmalar va mijozlar savollari shu yerga keladi."
              : "Чтобы войти как менеджер, отправьте свой номер кнопкой ниже. Если номер в списке менеджеров, сюда начнут приходить заказы и вопросы клиентов.",
          reply_markup: sharePhoneKeyboard(locale),
        });
      return;
    case "/menu":
      await say(chatId, isManager ? MANAGER_HELP : T[locale].help, locale, isManager);
      return;
    case "/help":
      await say(chatId, isManager ? `${MANAGER_HELP}\n\n${T[locale].help}` : T[locale].help, locale, isManager);
      return;
    case "/id":
      await sendMessage(chatId, T[locale].id(chatId));
      return;
  }

  // An order number typed in: open its card (managers: any order; customers: their own).
  const orderNo = text.match(ORDER_NO)?.[0]?.toUpperCase();
  if (orderNo && (isManager || state.mode !== "manager")) {
    if (isManager) await managerOrderCard(chatId, orderNo);
    else await customerOrderCard(chatId, orderNo, locale);
    return;
  }

  if (isManager && text) {
    // A manager typing without Reply: remind how answering works.
    await say(chatId, MANAGER_HELP, locale, true);
    return;
  }
  if (state.mode === "manager") {
    await relayToManagers(msg, state, locale);
    return;
  }
  if (!text && msg.photo?.length) {
    // A photo of a part: the AI tries to recognise it and find it in the catalog.
    void tg("sendChatAction", { chat_id: chatId, action: "typing" });
    const image = await photoForAI(msg.photo);
    if (image) {
      const q = msg.caption?.trim().slice(0, 500) || (locale === "uz" ? "Bu qanday qism? Uni katalogdan toping." : "Что это за деталь? Найдите её в каталоге.");
      await answerWithAI(state, locale, `📷 ${q}`, image);
      return;
    }
  }
  if (!text) {
    await sendMessage(chatId, T[locale].textOnly, [[{ text: T[locale].askManager, callback_data: "manager" }]]);
    return;
  }
  await answerWithAI(state, locale, text.slice(0, 1000));
}

async function handleCallback(cb: TgCallback) {
  const chatId = cb.message?.chat.id;
  if (!chatId || cb.message?.chat.type !== "private") {
    await tg("answerCallbackQuery", { callback_query_id: cb.id });
    return;
  }
  const state = await loadChat(cb.from, chatId);
  const locale: Locale = state.locale === "uz" ? "uz" : "ru";
  const isManager = state.role === "manager" || managerChatIds().includes(chatId);
  const editId = cb.message?.message_id;
  const data = cb.data ?? "";
  const [kind, ...rest] = data.split(":");
  const arg = rest.join(":");
  let toast = "";

  switch (kind) {
    case "manager":
      await enterManagerMode(chatId, locale);
      break;
    case "i":
      if (arg) await showInfoPage(chatId, locale, arg, editId);
      else await showInfo(chatId, locale, editId);
      break;
    // customer
    case "ol":
      await customerOrderList(chatId, locale, editId);
      break;
    case "o":
      await customerOrderCard(chatId, arg, locale, editId);
      break;
    case "oc":
    case "oy":
      await customerCancel(chatId, arg, locale, editId, kind === "oy");
      break;
    case "oq": {
      const header = await orderQuestionHeader(chatId, arg);
      if (!header) break;
      const from = cb.from;
      const who = [from.first_name, from.last_name].filter(Boolean).join(" ") || "Клиент";
      if (await relayHeader(chatId, `${header}\nКлиент: ${who}${from.username ? ` (@${from.username})` : ""}`)) {
        await saveChat(chatId, { mode: "manager" });
        await say(chatId, askedText(arg, locale), locale);
      } else {
        await sendMessage(chatId, noManagerText(locale), [directButton(locale)]);
      }
      break;
    }
    // manager (checked on every press)
    case "m":
      if (isManager) await managerOrderCard(chatId, arg, editId);
      break;
    case "ml":
      if (isManager) await managerOrderList(chatId, arg === "active" ? "active" : "new", editId);
      break;
    case "s":
    case "sy":
      if (isManager) toast = await managerSetStatus(chatId, arg, editId, kind === "sy", `telegram:${cb.from.username ?? cb.from.id}`);
      break;
    case "mw":
      if (isManager) {
        const prompt = await managerWritePrompt(chatId, arg);
        if (prompt) {
          const db = await getDb();
          await db
            .insert(schema.telegramRelays)
            .values({ managerChatId: chatId, managerMessageId: prompt.messageId, clientChatId: prompt.clientChatId })
            .onConflictDoNothing();
        } else toast = "У заказа нет Telegram-чата клиента";
      }
      break;
  }
  await tg("answerCallbackQuery", { callback_query_id: cb.id, ...(toast ? { text: toast } : {}) });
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
}) {
  const link = url(o.locale, `/order/${o.orderNumber}?t=${guestToken(o.orderId)}`);
  const total = formatUZS(o.totalMinor, o.locale);
  try {
    if (o.telegramChatId) {
      const text =
        o.locale === "uz"
          ? `✅ Buyurtma ${o.orderNumber} qabul qilindi. Summa: ${total}.\nMenejer tez orada ${SHOP_CONTACTS.managerPhone} raqamidan mosligi va yetkazib berishni tasdiqlash uchun bogʻlanadi. Holat — «📦 Buyurtmalarim».`
          : `✅ Заказ ${o.orderNumber} принят. Сумма: ${total}.\nМенеджер скоро свяжется с номера ${SHOP_CONTACTS.managerPhone}, чтобы подтвердить совместимость и доставку. Статус — «📦 Мои заказы».`;
      await sendMessage(o.telegramChatId, text, [[{ text: T[o.locale].order, web_app: { url: link } }]]);
    }
    for (const id of await allManagerChatIds()) await managerNewOrder(id, o.orderNumber);
  } catch (e) {
    console.error("[telegram] order notify failed", o.orderNumber, (e as Error).message);
  }
}

/** Website inquiries ("contact a manager", forms) also go to the managers' Telegram. */
export async function notifyInquiryTelegram(row: { id: string; source: string; name: string; phone: string | null; email: string | null; message: string; vehicle: string | null; sku: string | null }) {
  const managers = await allManagerChatIds();
  if (!managers.length) return false;
  const text = [
    `${row.source === "quick_order" ? "⚡ ЗАКАЗ В 1 КЛИК — перезвоните клиенту" : row.source === "ai_handoff" ? "📨 Вопрос из AI-помощника на сайте" : "📨 Обращение с сайта"} ${row.id}`,
    `Имя: ${row.name}`,
    `Телефон: ${row.phone ?? "—"}`,
    row.email ? `Email: ${row.email}` : "",
    row.vehicle ? `Автомобиль: ${row.vehicle}` : "",
    row.sku ? `Артикул: ${row.sku}` : "",
    "",
    row.message,
  ]
    .filter((l, i, a) => l || a[i - 1])
    .join("\n");
  let any = false;
  for (const id of managers) {
    if (await sendMessage(id, text.slice(0, 3900), [[{ text: "Открыть в админке", url: `${appUrl()}/ru/admin/inquiries` }]])) any = true;
  }
  return any;
}
