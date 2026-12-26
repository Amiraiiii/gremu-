import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { handleUpdate, type TgUpdate } from "@/features/telegram/bot";
import { buildQuote } from "@/features/cart/quote";
import { createOrder } from "@/features/orders/service";
import { getDb, schema } from "@/lib/db";
import { eq } from "drizzle-orm";

/** Telegram Bot API faked at the fetch level: every call is recorded, sendMessage returns ids. */
type Call = { method: string; body: Record<string, unknown>; id: number };
let calls: Call[] = [];
let nextId = 1000;
const realFetch = globalThis.fetch;

beforeAll(() => {
  process.env.TELEGRAM_BOT_TOKEN = "123:test";
  process.env.TELEGRAM_MANAGER_USERNAMES = "shop_owner";
  process.env.TELEGRAM_MANAGER_PHONES = "+998 90 000 00 00";
  globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = String(input);
    if (!u.startsWith("https://api.telegram.org/")) return realFetch(input, init);
    const method = u.split("/").pop()!;
    const body = JSON.parse(String(init?.body ?? "{}"));
    const id = nextId++;
    calls.push({ method, body, id });
    return new Response(JSON.stringify({ ok: true, result: { message_id: id } }), { headers: { "Content-Type": "application/json" } });
  }) as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_MANAGER_USERNAMES;
  delete process.env.TELEGRAM_MANAGER_PHONES;
});
beforeEach(() => {
  calls = [];
});

const CLIENT = 5001;
const MANAGER = 7007;
let uid = 1;
const msg = (chat: number, text: string | undefined, extra: Record<string, unknown> = {}): TgUpdate => ({
  update_id: uid++,
  message: {
    message_id: uid++,
    chat: { id: chat, type: "private" },
    from: chat === MANAGER ? { id: MANAGER, first_name: "Owner", username: "shop_owner" } : { id: CLIENT, first_name: "Client", username: "client1", language_code: "ru" },
    ...(text !== undefined ? { text } : {}),
    ...extra,
  } as TgUpdate["message"],
});
const sentTo = (chat: number) => calls.filter((c) => c.body.chat_id === chat);

describe("Telegram bot", () => {
  it("/start shows the menu keyboard with the Mini App shop button", async () => {
    await handleUpdate(msg(CLIENT, "/start"));
    const withKeyboard = sentTo(CLIENT).find((c) => (c.body.reply_markup as { keyboard?: unknown })?.keyboard);
    expect(withKeyboard).toBeTruthy();
    const kb = JSON.stringify(withKeyboard!.body.reply_markup);
    expect(kb).toContain("http://localhost:3000/ru");
    expect(kb).toContain("👨‍💼 Менеджер");
  });

  it("without a connected manager, offers the request form, not a personal account", async () => {
    await handleUpdate(msg(CLIENT, "👨‍💼 Менеджер"));
    expect(JSON.stringify(sentTo(CLIENT))).toContain("/ru/contact");
    expect(JSON.stringify(sentTo(CLIENT))).not.toContain("t.me/");
  });

  it("the manager is recognised by username on /start", async () => {
    await handleUpdate(msg(MANAGER, "/start"));
    expect(JSON.stringify(sentTo(MANAGER))).toContain("подключены как менеджер");
  });

  it("relays a client's question to the manager and the manager's Reply back", async () => {
    await handleUpdate(msg(CLIENT, "👨‍💼 Менеджер"));
    expect(JSON.stringify(sentTo(CLIENT))).toContain("Вы пишете менеджеру");

    calls = [];
    await handleUpdate(msg(CLIENT, "Нужны колодки на Tucson 2019"));
    const toManager = sentTo(MANAGER).find((c) => c.method === "sendMessage");
    expect(String(toManager?.body.text)).toContain("Нужны колодки на Tucson 2019");
    expect(String(toManager?.body.text)).toContain("@client1");
    expect(JSON.stringify(sentTo(CLIENT))).toContain("Передал менеджеру");

    const relayedId = toManager!.id;
    calls = [];
    await handleUpdate(msg(MANAGER, "Есть в наличии, 350 000 сум", { reply_to_message: { message_id: relayedId } }));
    const toClient = sentTo(CLIENT).find((c) => c.method === "sendMessage");
    expect(String(toClient?.body.text)).toBe("👨‍💼 Менеджер: Есть в наличии, 350 000 сум");
  });

  it("relays photos with copyMessage", async () => {
    calls = [];
    await handleUpdate(msg(CLIENT, undefined, { photo: [{ file_id: "x" }] }));
    expect(calls.some((c) => c.method === "copyMessage" && c.body.chat_id === MANAGER && c.body.from_chat_id === CLIENT)).toBe(true);
  });

  it("returns to AI mode; without a Gemini key it says so and offers a manager", async () => {
    await handleUpdate(msg(CLIENT, "🤖 Спросить AI"));
    calls = [];
    await handleUpdate(msg(CLIENT, "колодки на Sonata"));
    const reply = JSON.stringify(sentTo(CLIENT));
    expect(reply).toContain("недоступен");
    expect(reply).toContain("callback_data");
    expect(sentTo(MANAGER)).toHaveLength(0);
  });

  it("switches language from the menu", async () => {
    calls = [];
    await handleUpdate(msg(CLIENT, "🌐 Oʻzbekcha"));
    expect(JSON.stringify(sentTo(CLIENT))).toContain("🛒 Doʻkon");
  });

  it("ignores group chats", async () => {
    calls = [];
    await handleUpdate({ update_id: uid++, message: { message_id: 1, chat: { id: -100, type: "group" }, from: { id: 1 }, text: "hi" } });
    expect(calls).toHaveLength(0);
  });

  // ---------- orders

  const press = (chat: number, data: string, messageId = 1): TgUpdate => ({
    update_id: uid++,
    callback_query: {
      id: String(uid++),
      from: chat === MANAGER ? { id: MANAGER, first_name: "Owner", username: "shop_owner" } : { id: chat, first_name: "Client", username: "client1" },
      data,
      message: { message_id: messageId, chat: { id: chat, type: "private" } },
    },
  });
  const settle = () => new Promise((r) => setTimeout(r, 300));
  const statusOf = async (n: string) => (await (await getDb()).query.orders.findFirst({ where: eq(schema.orders.orderNumber, n) }))!.status;

  async function placeOrder(): Promise<string> {
    const q = await buildQuote({ locale: "ru", items: [{ id: "demo-001", qty: 2 }] });
    const res = await createOrder(
      {
        locale: "ru", name: "TG Buyer", phone: "+998901112233", email: "", region: "tashkent_city", city: "Ташкент",
        address: "Тестовая 1", deliveryMethod: "agree_with_manager", paymentMethod: "after_confirmation", note: "",
        consent: true, items: [{ id: "demo-001", qty: 2 }], expectedTotalMinor: q.subtotalMinor,
      },
      null, null, CLIENT,
    );
    if (!res.ok) throw new Error("order not created");
    await settle();
    return res.orderNumber;
  }

  it("a new order: the buyer gets a confirmation, the manager a card with status buttons", async () => {
    calls = [];
    const n = await placeOrder();
    expect(JSON.stringify(sentTo(CLIENT))).toContain(`Заказ ${n} принят`);
    const card = sentTo(MANAGER).find((c) => String(c.body.text).includes(n));
    expect(String(card?.body.text)).toContain("TG Buyer");
    expect(JSON.stringify(card?.body.reply_markup)).toContain(`s:${n}:new:confirmed`);
    expect(JSON.stringify(card?.body.reply_markup)).toContain(`s:${n}:new:cancelled`);
  });

  it("customer: list → card with items, repeat link and cancel → confirm → cancelled, manager told", async () => {
    const n = await placeOrder();
    calls = [];
    await handleUpdate(msg(CLIENT, "📦 Мои заказы"));
    expect(JSON.stringify(sentTo(CLIENT))).toContain(`o:${n}`);

    calls = [];
    await handleUpdate(press(CLIENT, `o:${n}`, 77));
    const card = calls.find((c) => c.method === "editMessageText");
    expect(card?.body.message_id).toBe(77);
    expect(String(card?.body.text)).toContain("× 2");
    const kb = JSON.stringify(card?.body.reply_markup);
    expect(kb).toMatch(/\/(ru|uz)\/cart\?add=demo-001%3A2/);
    expect(kb).toContain(`oc:${n}`);

    await handleUpdate(press(CLIENT, `oc:${n}`));
    expect(await statusOf(n)).toBe("new"); // asks first
    calls = [];
    await handleUpdate(press(CLIENT, `oy:${n}`));
    await settle();
    expect(await statusOf(n)).toBe("cancelled");
    expect(JSON.stringify(sentTo(MANAGER))).toContain(`Клиент отменил заказ ${n}`);
  });

  it("manager: status buttons move the order and the buyer is notified; strangers cannot", async () => {
    const n = await placeOrder();
    await handleUpdate(press(CLIENT, `s:${n}:new:confirmed`)); // a customer pressing a forged button
    expect(await statusOf(n)).toBe("new");

    calls = [];
    await handleUpdate(press(MANAGER, `s:${n}:new:confirmed`, 90));
    await settle();
    expect(await statusOf(n)).toBe("confirmed");
    expect(JSON.stringify(sentTo(CLIENT))).toContain("подтвердил");
    const edited = calls.find((c) => c.method === "editMessageText" && c.body.chat_id === MANAGER);
    expect(JSON.stringify(edited?.body.reply_markup)).toContain(`s:${n}:confirmed:processing`);

    // A stale button (status already changed) is refused.
    await handleUpdate(press(MANAGER, `s:${n}:new:cancelled`));
    await handleUpdate(press(MANAGER, `sy:${n}:new:cancelled`));
    expect(await statusOf(n)).toBe("confirmed");
  });

  it("manager: \"write to client\" + Reply reaches the buyer; manager lists show the order", async () => {
    const n = await placeOrder();
    calls = [];
    await handleUpdate(press(MANAGER, `mw:${n}`));
    const prompt = sentTo(MANAGER).find((c) => String(c.body.text).includes("Ответьте"));
    calls = [];
    await handleUpdate(msg(MANAGER, "Деталь будет завтра", { reply_to_message: { message_id: prompt!.id } }));
    expect(JSON.stringify(sentTo(CLIENT))).toContain("Деталь будет завтра");

    calls = [];
    await handleUpdate(msg(MANAGER, "📋 Новые заказы"));
    expect(JSON.stringify(sentTo(MANAGER))).toContain(`m:${n}`);
    calls = [];
    await handleUpdate(msg(MANAGER, "новые заказы")); // typed by hand, no emoji
    expect(JSON.stringify(sentTo(MANAGER))).toContain(`m:${n}`);
    calls = [];
    await handleUpdate(msg(MANAGER, "что-то непонятное"));
    expect(JSON.stringify(sentTo(MANAGER))).toContain("📋 Новые заказы"); // help comes with the keyboard
    calls = [];
    await handleUpdate(msg(MANAGER, n));
    expect(JSON.stringify(sentTo(MANAGER))).toContain(`s:${n}:new:confirmed`);
  });

  it("delivery & payment answers inside Telegram, without opening the website", async () => {
    await handleUpdate(msg(CLIENT, "🌐 Русский")); // back to Russian after the language test
    calls = [];
    await handleUpdate(msg(CLIENT, "ℹ️ Доставка и оплата"));
    const menu = JSON.stringify(sentTo(CLIENT));
    expect(menu).toContain("i:delivery");
    expect(menu).not.toContain("web_app");

    for (const [slug, title] of [["delivery", "Доставка"], ["payment", "Оплата"], ["returns", "Возврат"], ["faq", "вопрос"]]) {
      calls = [];
      await handleUpdate(press(CLIENT, "i:" + slug, 55));
      const page = calls.find((c) => c.method === "editMessageText");
      expect(page?.body.message_id).toBe(55);
      expect(String(page?.body.text)).toContain(title);
      expect(JSON.stringify(page?.body.reply_markup)).not.toContain("web_app");
      expect(JSON.stringify(page?.body.reply_markup)).toContain('"callback_data":"i"');
    }
    calls = [];
    await handleUpdate(press(CLIENT, "i:contact", 55));
    expect(JSON.stringify(calls)).toContain("Контакты");
    calls = [];
    await handleUpdate(press(CLIENT, "i", 55));
    expect(String(calls.find((c) => c.method === "editMessageText")?.body.text)).toContain("Доставка, оплата");
  });

  it("a manager phone shared by its owner makes the chat a manager; a forwarded contact does not", async () => {
    const PHONE_USER = 6006;
    const fromPhoneUser = { id: PHONE_USER, first_name: "Phone", username: "someone_else", language_code: "ru" };
    const up = (extra: Record<string, unknown>): TgUpdate => ({
      update_id: uid++,
      message: { message_id: uid++, chat: { id: PHONE_USER, type: "private" }, from: fromPhoneUser, ...extra } as TgUpdate["message"],
    });

    calls = [];
    await handleUpdate(up({ text: "/login" }));
    expect(JSON.stringify(sentTo(PHONE_USER))).toContain("request_contact");

    // Someone forwards the manager's contact card: user_id is not the sender — no access.
    calls = [];
    await handleUpdate(up({ contact: { phone_number: "+998 90 000 00 00", user_id: 12345 } }));
    await handleUpdate(up({ text: "📋 Новые заказы" }));
    expect(JSON.stringify(sentTo(PHONE_USER))).not.toContain("ml:active");

    // The owner shares their own number.
    calls = [];
    await handleUpdate(up({ contact: { phone_number: "998900000000", user_id: PHONE_USER } }));
    expect(JSON.stringify(sentTo(PHONE_USER))).toContain("Номер подтверждён");
    expect(JSON.stringify(sentTo(PHONE_USER))).toContain("📋 Новые заказы");
    calls = [];
    await handleUpdate(up({ text: "📋 Новые заказы" }));
    expect(JSON.stringify(sentTo(PHONE_USER))).toContain("ml:active");
  });

  it("contacts in the bot never show the manager's phone or username", async () => {
    calls = [];
    await handleUpdate(press(CLIENT, "i:contact", 56));
    expect(JSON.stringify(calls)).toContain("Контакты");
    expect(JSON.stringify(calls)).not.toMatch(/\+?998|shop_owner/);
  });

  it("the manager link t.me/<bot>?start=login asks for the phone right away", async () => {
    const NEW_USER = 6101;
    calls = [];
    await handleUpdate({
      update_id: uid++,
      message: { message_id: uid++, chat: { id: NEW_USER, type: "private" }, from: { id: NEW_USER, first_name: "Mgr" }, text: "/start login" },
    });
    expect(JSON.stringify(sentTo(NEW_USER))).toContain("request_contact");
  });

  it("client questions go to the phone manager first, then to the owner; a reply is shown to the other", async () => {
    // 6006 signed in by phone in an earlier test; 7007 (shop_owner) by username.
    await handleUpdate(msg(CLIENT, "👨‍💼 Менеджер"));
    calls = [];
    await handleUpdate(msg(CLIENT, "Есть фильтр на Elantra 2018?"));
    const order = calls.filter((c) => c.method === "sendMessage" && String(c.body.text).includes("Elantra")).map((c) => c.body.chat_id);
    expect(order.slice(0, 2)).toEqual([6006, MANAGER]);

    const toPhoneManager = calls.find((c) => c.body.chat_id === 6006 && String(c.body.text).includes("Elantra"))!;
    calls = [];
    await handleUpdate({
      update_id: uid++,
      message: {
        message_id: uid++,
        chat: { id: 6006, type: "private" },
        from: { id: 6006, first_name: "Phone", username: "someone_else" },
        text: "Есть, 120 000 сум",
        reply_to_message: { message_id: toPhoneManager.id },
      },
    });
    expect(JSON.stringify(sentTo(CLIENT))).toContain("Есть, 120 000 сум");
    expect(String(sentTo(MANAGER).find((c) => c.method === "sendMessage")?.body.text)).toContain("↪️ Phone ответил(а)");
  });
});
