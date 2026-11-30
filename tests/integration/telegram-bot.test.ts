import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { handleUpdate, type TgUpdate } from "@/features/telegram/bot";

/** Telegram Bot API faked at the fetch level: every call is recorded, sendMessage returns ids. */
type Call = { method: string; body: Record<string, unknown>; id: number };
let calls: Call[] = [];
let nextId = 1000;
const realFetch = globalThis.fetch;

beforeAll(() => {
  process.env.TELEGRAM_BOT_TOKEN = "123:test";
  process.env.TELEGRAM_MANAGER_USERNAMES = "Amii_rra";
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
    from: chat === MANAGER ? { id: MANAGER, first_name: "Amira", username: "Amii_rra" } : { id: CLIENT, first_name: "Client", username: "client1", language_code: "ru" },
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

  it("without a connected manager, offers the direct link to @Amii_rra", async () => {
    await handleUpdate(msg(CLIENT, "👨‍💼 Менеджер"));
    expect(JSON.stringify(sentTo(CLIENT))).toContain("https://t.me/Amii_rra");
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
});
