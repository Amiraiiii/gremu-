import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { DELIVERY_METHODS, PAYMENT_METHODS, REGIONS } from "@/config/shop";
import { TRANSITIONS, changeOrderStatus, isStatus, type OrderStatus } from "@/features/orders/admin";
import { guestToken } from "@/features/orders/service";
import type { Locale } from "@/i18n/config";
import { getDb, schema } from "@/lib/db";
import { formatUZS } from "@/lib/format";
import { appUrl, sendMessage, tg, type InlineButton } from "@/lib/telegram";

/**
 * Orders inside the Telegram bot.
 * Customer: list → order card (items, total, status) with Open / Repeat / Ask a manager / Cancel.
 * Manager: new and active orders → card with one button per allowed status change (same rules
 * as the admin panel), "write to the client", and a link to the admin page.
 * Every status change — from the bot or the admin panel — is reported to the customer's chat.
 *
 * callback_data (≤ 64 bytes): o:<n> card · ol list · oc:<n> cancel? · oy:<n> cancel! · oq:<n> ask
 *                             m:<n> card · ml:new|active list · s:<n>:<from>:<to> set · sy:<n>:<from>:<to> confirm · mw:<n> write
 */

type Order = typeof schema.orders.$inferSelect;
type Item = typeof schema.orderItems.$inferSelect;

const S = {
  ru: { new: "🆕 новый", confirmed: "✅ подтверждён", processing: "🛠 в работе", ready: "📦 готов к выдаче", shipped: "🚚 отправлен", completed: "✔️ выполнен", cancelled: "❌ отменён" },
  uz: { new: "🆕 yangi", confirmed: "✅ tasdiqlandi", processing: "🛠 jarayonda", ready: "📦 olib ketishga tayyor", shipped: "🚚 yuborildi", completed: "✔️ bajarildi", cancelled: "❌ bekor qilindi" },
} as const satisfies Record<Locale, Record<OrderStatus, string>>;

const L = {
  ru: {
    order: "Заказ",
    status: "Статус",
    total: "Итого",
    items: "Состав",
    delivery: "Получение",
    payment: "Оплата",
    open: "🔎 Открыть заказ",
    repeat: "🔁 Повторить заказ",
    ask: "💬 Вопрос по заказу",
    cancel: "❌ Отменить заказ",
    back: "⬅️ Все заказы",
    newOrder: "🛒 Новый заказ",
    list: "📦 Ваши заказы — нажмите на заказ, чтобы открыть:",
    none: "Заказов из Telegram пока нет. Нажмите «🛒 Новый заказ» — каталог откроется прямо здесь.",
    sureCancel: (n: string) => `Отменить заказ ${n}? Это действие нельзя отменить.`,
    yesCancel: "Да, отменить",
    no: "Нет",
    cancelled: (n: string) => `❌ Заказ ${n} отменён.`,
    cantCancel: "Этот заказ уже нельзя отменить в боте — напишите менеджеру.",
    notFound: "Заказ не найден.",
    asked: (n: string) => `💬 Пишите вопрос по заказу ${n} — передам менеджеру. Можно прислать фото.`,
    noManager: "Менеджер сейчас не на связи в боте. Оставьте запрос — с вами свяжутся.",
    update: (n: string) => `Заказ ${n}:`,
    statusText: {
      confirmed: "менеджер подтвердил заказ. Скоро свяжемся по оплате и доставке.",
      processing: "заказ собирается.",
      ready: "заказ готов к выдаче.",
      shipped: "заказ отправлен.",
      completed: "заказ выполнен. Спасибо, что выбрали gremu!",
      cancelled: "заказ отменён. Если это ошибка — напишите менеджеру.",
      new: "заказ принят.",
    } as Record<OrderStatus, string>,
  },
  uz: {
    order: "Buyurtma",
    status: "Holat",
    total: "Jami",
    items: "Tarkib",
    delivery: "Olish",
    payment: "Toʻlov",
    open: "🔎 Buyurtmani ochish",
    repeat: "🔁 Takrorlash",
    ask: "💬 Buyurtma boʻyicha savol",
    cancel: "❌ Bekor qilish",
    back: "⬅️ Barcha buyurtmalar",
    newOrder: "🛒 Yangi buyurtma",
    list: "📦 Buyurtmalaringiz — ochish uchun bosing:",
    none: "Telegram orqali buyurtmalar hali yoʻq. «🛒 Yangi buyurtma»ni bosing — katalog shu yerda ochiladi.",
    sureCancel: (n: string) => `${n} buyurtmasi bekor qilinsinmi? Buni qaytarib boʻlmaydi.`,
    yesCancel: "Ha, bekor qilish",
    no: "Yoʻq",
    cancelled: (n: string) => `❌ ${n} buyurtmasi bekor qilindi.`,
    cantCancel: "Bu buyurtmani botda bekor qilib boʻlmaydi — menejerga yozing.",
    notFound: "Buyurtma topilmadi.",
    asked: (n: string) => `💬 ${n} buyurtmasi boʻyicha savolingizni yozing — menejerga yetkazaman. Foto yuborish mumkin.`,
    noManager: "Menejer hozir botda emas. Soʻrov qoldiring — siz bilan bogʻlanishadi.",
    update: (n: string) => `${n} buyurtmasi:`,
    statusText: {
      confirmed: "menejer buyurtmani tasdiqladi. Toʻlov va yetkazish boʻyicha tez orada bogʻlanamiz.",
      processing: "buyurtma yigʻilmoqda.",
      ready: "buyurtma olib ketishga tayyor.",
      shipped: "buyurtma yuborildi.",
      completed: "buyurtma bajarildi. gremu’ni tanlaganingiz uchun rahmat!",
      cancelled: "buyurtma bekor qilindi. Agar bu xato boʻlsa — menejerga yozing.",
      new: "buyurtma qabul qilindi.",
    } as Record<OrderStatus, string>,
  },
} as const;

/** Manager buttons per target status. */
const ACTION: Record<OrderStatus, string> = {
  new: "🆕 Новый",
  confirmed: "✅ Подтвердить",
  processing: "🛠 В работу",
  ready: "📦 Готов к выдаче",
  shipped: "🚚 Отправлен",
  completed: "✔️ Выполнен",
  cancelled: "❌ Отменить",
};
const ACTIVE: OrderStatus[] = ["confirmed", "processing", "ready", "shipped"];

const loc = (o: Order): Locale => (o.locale === "uz" ? "uz" : "ru");
const orderUrl = (o: Order, locale: Locale = loc(o)) => `${appUrl()}/${locale}/order/${o.orderNumber}?t=${guestToken(o.id)}`;
const repeatUrl = (items: Item[], locale: Locale) => {
  const p = new URLSearchParams();
  for (const i of items) if (i.productId) p.append("add", `${i.productId}:${i.quantity}`);
  return `${appUrl()}/${locale}/cart?${p}`;
};
const statusOf = (o: Order): OrderStatus => (isStatus(o.status) ? o.status : "new");

async function load(number: string): Promise<{ order: Order; items: Item[] } | null> {
  if (!/^GR-\d{6}-[A-Z0-9]{4}$/.test(number)) return null;
  const db = await getDb();
  const order = await db.query.orders.findFirst({ where: eq(schema.orders.orderNumber, number) });
  if (!order) return null;
  const items = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, order.id));
  return { order, items };
}

/** Send a new message, or replace the one the button was pressed on. */
async function show(chatId: number, text: string, buttons: InlineButton[][], editId?: number) {
  const markup = { inline_keyboard: buttons };
  if (editId) {
    const ok = await tg("editMessageText", { chat_id: chatId, message_id: editId, text, reply_markup: markup, link_preview_options: { is_disabled: true } });
    if (ok) return;
  }
  await sendMessage(chatId, text, buttons);
}

function itemLines(items: Item[], locale: Locale) {
  return items.map((i) => `• ${i.productTitleSnapshot} × ${i.quantity} — ${formatUZS(i.lineTotalMinor, locale)}`).join("\n");
}

function details(order: Order, items: Item[], locale: Locale) {
  const l = L[locale];
  const delivery = DELIVERY_METHODS.find((d) => d.code === order.deliveryMethod)?.label[locale] ?? order.deliveryMethod;
  const payment = PAYMENT_METHODS.find((p) => p.code === order.paymentMethod)?.label[locale] ?? order.paymentMethod;
  const date = new Intl.DateTimeFormat(locale === "uz" ? "uz-UZ" : "ru-RU", { dateStyle: "medium", timeZone: "Asia/Tashkent" }).format(order.createdAt);
  return [
    `${l.order} ${order.orderNumber} · ${date}`,
    `${l.status}: ${S[locale][statusOf(order)]}`,
    "",
    `${l.items}:`,
    itemLines(items, locale),
    "",
    `${l.total}: ${formatUZS(order.totalMinor, locale)}`,
    `${l.delivery}: ${delivery}`,
    `${l.payment}: ${payment}`,
  ].join("\n");
}

// ---------- customer

export async function customerOrderList(chatId: number, locale: Locale, editId?: number) {
  const db = await getDb();
  const rows = await db.query.orders.findMany({ where: eq(schema.orders.telegramChatId, chatId), orderBy: [desc(schema.orders.createdAt)], limit: 8 });
  const l = L[locale];
  const shop: InlineButton[] = [{ text: l.newOrder, web_app: { url: `${appUrl()}/${locale}/catalog` } }];
  if (!rows.length) return show(chatId, l.none, [shop], editId);
  const buttons: InlineButton[][] = rows.map((o) => [
    { text: `${o.orderNumber} · ${S[locale][statusOf(o)]} · ${formatUZS(o.totalMinor, locale)}`, callback_data: `o:${o.orderNumber}` },
  ]);
  buttons.push(shop);
  return show(chatId, l.list, buttons, editId);
}

export async function customerOrderCard(chatId: number, number: string, locale: Locale, editId?: number) {
  const data = await load(number);
  if (!data || data.order.telegramChatId !== chatId) return show(chatId, L[locale].notFound, [], editId);
  const { order, items } = data;
  const l = L[locale];
  const buttons: InlineButton[][] = [[{ text: l.open, web_app: { url: orderUrl(order, locale) } }]];
  if (items.some((i) => i.productId)) buttons.push([{ text: l.repeat, web_app: { url: repeatUrl(items, locale) } }]);
  buttons.push([{ text: l.ask, callback_data: `oq:${order.orderNumber}` }]);
  if (statusOf(order) === "new") buttons.push([{ text: l.cancel, callback_data: `oc:${order.orderNumber}` }]);
  buttons.push([{ text: l.back, callback_data: "ol" }]);
  return show(chatId, details(order, items, locale), buttons, editId);
}

export async function customerCancel(chatId: number, number: string, locale: Locale, editId: number | undefined, confirmed: boolean) {
  const data = await load(number);
  const l = L[locale];
  if (!data || data.order.telegramChatId !== chatId) return show(chatId, l.notFound, [], editId);
  if (statusOf(data.order) !== "new") return show(chatId, l.cantCancel, [[{ text: l.back, callback_data: "ol" }]], editId);
  if (!confirmed) {
    return show(chatId, l.sureCancel(number), [[{ text: l.yesCancel, callback_data: `oy:${number}` }, { text: l.no, callback_data: `o:${number}` }]], editId);
  }
  const res = await changeOrderStatus({ number, to: "cancelled", expected: "new", note: "Отменён клиентом в Telegram", actor: `telegram:${chatId}` });
  if (!res.ok) return show(chatId, l.cantCancel, [[{ text: l.back, callback_data: "ol" }]], editId);
  return show(chatId, l.cancelled(number), [[{ text: l.back, callback_data: "ol" }]], editId);
}

/** "Question about this order": returns the header for the managers, or null if not the owner. */
export async function orderQuestionHeader(chatId: number, number: string): Promise<string | null> {
  const data = await load(number);
  if (!data || data.order.telegramChatId !== chatId) return null;
  return `💬 Вопрос по заказу ${number} (${S.ru[statusOf(data.order)]}, ${formatUZS(data.order.totalMinor, "ru")}). Ответьте (Reply), чтобы написать клиенту.`;
}
export const askedText = (number: string, locale: Locale) => L[locale].asked(number);
export const noManagerText = (locale: Locale) => L[locale].noManager;

// ---------- manager

function managerText(order: Order, items: Item[]) {
  const region = REGIONS.find((r) => r.code === order.region)?.ru ?? order.region ?? "";
  return [
    details(order, items, "ru"),
    "",
    `Клиент: ${order.customerName}`,
    `Телефон: ${order.customerPhone}`,
    order.customerEmail ? `Email: ${order.customerEmail}` : "",
    [region, order.city, order.addressLine].filter(Boolean).length ? `Адрес: ${[region, order.city, order.addressLine].filter(Boolean).join(", ")}` : "",
    order.customerNote ? `Комментарий: ${order.customerNote}` : "",
    `Источник: ${order.telegramChatId ? "Telegram" : "сайт"}`,
  ]
    .filter((l, i, a) => l || a[i - 1])
    .join("\n");
}

function managerButtons(order: Order): InlineButton[][] {
  const from = statusOf(order);
  const moves = TRANSITIONS[from] ?? [];
  const rows: InlineButton[][] = [];
  const forward = moves.filter((s) => s !== "cancelled");
  for (let i = 0; i < forward.length; i += 2) {
    rows.push(forward.slice(i, i + 2).map((to) => ({ text: ACTION[to], callback_data: `s:${order.orderNumber}:${from}:${to}` })));
  }
  if (moves.includes("cancelled")) rows.push([{ text: ACTION.cancelled, callback_data: `s:${order.orderNumber}:${from}:cancelled` }]);
  if (order.telegramChatId) rows.push([{ text: "💬 Написать клиенту", callback_data: `mw:${order.orderNumber}` }]);
  rows.push([
    { text: "🔗 В админке", url: `${appUrl()}/ru/admin/orders/${order.orderNumber}` },
    { text: "🔄 Обновить", callback_data: `m:${order.orderNumber}` },
  ]);
  return rows;
}

export async function managerOrderCard(chatId: number, number: string, editId?: number) {
  const data = await load(number);
  if (!data) return show(chatId, "Заказ не найден.", [], editId);
  return show(chatId, managerText(data.order, data.items), managerButtons(data.order), editId);
}

/** New-order message for managers: the full card with action buttons. */
export async function managerNewOrder(chatId: number, number: string) {
  const data = await load(number);
  if (!data) return;
  await sendMessage(chatId, `🆕 Новый заказ${data.order.telegramChatId ? " из Telegram" : " с сайта"}\n\n${managerText(data.order, data.items)}`, managerButtons(data.order));
}

export async function managerOrderList(chatId: number, which: "new" | "active", editId?: number) {
  const db = await getDb();
  const statuses: OrderStatus[] = which === "new" ? ["new"] : ACTIVE;
  const rows = await db.query.orders.findMany({ where: inArray(schema.orders.status, statuses), orderBy: [desc(schema.orders.createdAt)], limit: 15 });
  const title = which === "new" ? "📋 Новые заказы" : "📦 Заказы в работе";
  const switchBtn: InlineButton[] = [
    which === "new" ? { text: "📦 В работе", callback_data: "ml:active" } : { text: "📋 Новые", callback_data: "ml:new" },
  ];
  if (!rows.length) return show(chatId, `${title}: пусто.`, [switchBtn], editId);
  const buttons: InlineButton[][] = rows.map((o) => [
    { text: `${o.orderNumber} · ${S.ru[statusOf(o)]} · ${o.customerName.slice(0, 18)} · ${formatUZS(o.totalMinor, "ru")}`, callback_data: `m:${o.orderNumber}` },
  ]);
  buttons.push(switchBtn);
  return show(chatId, `${title} (${rows.length}):`, buttons, editId);
}

/** A status button. Cancelling asks once more. Returns a short toast for the button press. */
export async function managerSetStatus(chatId: number, raw: string, editId: number | undefined, confirmed: boolean, actor: string): Promise<string> {
  const [number, from, to] = raw.split(":");
  if (!number || !isStatus(from ?? "") || !isStatus(to ?? "")) return "Неверная кнопка";
  if (to === "cancelled" && !confirmed) {
    await show(
      chatId,
      `Отменить заказ ${number}? Клиент получит уведомление.`,
      [[{ text: "Да, отменить", callback_data: `sy:${number}:${from}:${to}` }, { text: "Нет", callback_data: `m:${number}` }]],
      editId,
    );
    return "";
  }
  const res = await changeOrderStatus({ number, to: to as OrderStatus, expected: from as OrderStatus, note: "Изменено в Telegram", actor });
  await managerOrderCard(chatId, number, editId);
  if (res.ok) return `Статус: ${S.ru[to as OrderStatus]}`;
  return res.error === "stale" ? "Статус уже изменили — карточка обновлена" : "Так изменить нельзя";
}

/** Prompt in the manager chat that is linked to the client: a Reply to it goes to the client. */
export async function managerWritePrompt(chatId: number, number: string): Promise<{ messageId: number; clientChatId: number } | null> {
  const data = await load(number);
  if (!data?.order.telegramChatId) return null;
  const sent = await tg<{ message_id: number }>("sendMessage", {
    chat_id: chatId,
    text: `✍️ Ответьте (Reply) на это сообщение — текст уйдёт клиенту ${data.order.customerName} по заказу ${number}.`,
  });
  return sent ? { messageId: sent.message_id, clientChatId: data.order.telegramChatId } : null;
}

// ---------- status notices (called after every successful change, also from the admin panel)

export async function notifyStatusChange(number: string, to: OrderStatus, actor: string) {
  const data = await load(number);
  if (!data) return;
  const { order } = data;
  const locale = loc(order);
  // Tell the customer, unless the customer made the change in the bot (they already saw it).
  if (order.telegramChatId && actor !== `telegram:${order.telegramChatId}`) {
    await sendMessage(order.telegramChatId, `${S[locale][to].split(" ")[0]} ${L[locale].update(number)} ${L[locale].statusText[to]}`, [
      [{ text: L[locale].open, callback_data: `o:${number}` }],
    ]);
  }
  // A customer cancelling in the bot: tell the managers.
  if (order.telegramChatId && actor === `telegram:${order.telegramChatId}` && to === "cancelled") {
    const { allManagerChatIds } = await import("./bot");
    for (const id of await allManagerChatIds()) {
      await sendMessage(id, `❌ Клиент отменил заказ ${number} в Telegram (${order.customerName}, ${order.customerPhone}).`, [
        [{ text: "Открыть заказ", callback_data: `m:${number}` }],
      ]);
    }
  }
}

/** Is this chat allowed to manage orders? */
export async function isManagerChat(chatId: number): Promise<boolean> {
  const db = await getDb();
  const row = await db.query.telegramChats.findFirst({
    where: and(eq(schema.telegramChats.chatId, chatId), eq(schema.telegramChats.role, "manager")),
  });
  return Boolean(row);
}
