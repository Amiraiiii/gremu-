import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { POST as quickOrder } from "@/app/api/quick-order/route";
import { GET as suggest } from "@/app/api/search/suggest/route";
import { POST as assistantChat } from "@/app/api/assistant/chat/route";
import { listInquiries } from "@/features/inquiries/service";
import { chat } from "@/features/assistant/gemini";

const json = (url: string, body: unknown, ip = "10.0.0.1") =>
  new Request(url, { method: "POST", headers: { "content-type": "application/json", "x-real-ip": ip }, body: JSON.stringify(body) });

describe("Buy in 1 click", () => {
  it("saves a call-back request with the product from the catalog (not from the client)", async () => {
    const res = await quickOrder(json("http://localhost/api/quick-order", { locale: "ru", productId: "demo-001", qty: 2, phone: "+998 90 111 22 33", consent: true }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    const list = await listInquiries({});
    const row = list.rows.find((r) => r.id === body.id)!;
    expect(row.source).toBe("quick_order");
    expect(row.phone).toBe("+998 90 111 22 33");
    expect(row.message).toContain("Количество: 2");
    expect(row.sku).toBeTruthy();
  });

  it("rejects a bad phone, an unknown product, and plain form posts", async () => {
    expect((await quickOrder(json("http://localhost/api/quick-order", { locale: "ru", productId: "demo-001", phone: "abc", consent: true }, "10.0.0.2"))).status).toBe(422);
    expect((await quickOrder(json("http://localhost/api/quick-order", { locale: "ru", productId: "nope", phone: "+998901112233", consent: true }, "10.0.0.3"))).status).toBe(404);
    const form = new Request("http://localhost/api/quick-order", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "phone=1" });
    expect((await quickOrder(form)).status).toBe(415);
  });

  it("is rate limited per client", async () => {
    let last = 0;
    for (let i = 0; i < 7; i++) {
      last = (await quickOrder(json("http://localhost/api/quick-order", { locale: "ru", productId: "demo-001", phone: "+998901112233", consent: true }, "10.0.0.9"))).status;
    }
    expect(last).toBe(429);
  });
});

describe("search suggestions", () => {
  it("returns up to 6 matches for 2+ characters and nothing for 1", async () => {
    const one = await (await suggest(new Request("http://localhost/api/search/suggest?q=ф&locale=ru"))).json();
    expect(one.items).toEqual([]);
    const res = await (await suggest(new Request("http://localhost/api/search/suggest?q=фильтр&locale=ru"))).json();
    expect(res.ok).toBe(true);
    expect(res.items.length).toBeGreaterThan(0);
    expect(res.items.length).toBeLessThanOrEqual(6);
    expect(res.items[0]).toHaveProperty("slug");
    expect(res.items[0]).toHaveProperty("priceMinor");
  });
});

describe("photo search", () => {
  const realFetch = globalThis.fetch;
  let sent: unknown = null;
  beforeAll(() => {
    process.env.GEMINI_API_KEY = "test-key";
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).includes("generativelanguage.googleapis.com")) return realFetch(input, init);
      sent = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Похоже на масляный фильтр." }] }, finishReason: "STOP" }] }), {
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;
  });
  afterAll(() => {
    globalThis.fetch = realFetch;
    delete process.env.GEMINI_API_KEY;
  });

  it("sends the photo to Gemini with the question", async () => {
    const r = await chat("ru", [{ role: "user", text: "Что это?", image: { mimeType: "image/jpeg", data: "QUJD" } }], null);
    expect(r.reply).toContain("фильтр");
    const parts = (sent as { contents: { parts: Record<string, unknown>[] }[] }).contents[0].parts;
    expect(parts[0]).toEqual({ inlineData: { mimeType: "image/jpeg", data: "QUJD" } });
    expect(parts[1]).toEqual({ text: "Что это?" });
  });

  it("the chat API accepts a photo and rejects junk in its place", async () => {
    const ok = await assistantChat(json("http://localhost/api/assistant/chat", { locale: "ru", messages: [{ role: "user", text: "Что это?" }], image: { mimeType: "image/jpeg", data: "QUJD" } }, "10.1.0.1"));
    expect(ok.status).toBe(200);
    const bad = await assistantChat(json("http://localhost/api/assistant/chat", { locale: "ru", messages: [{ role: "user", text: "Что это?" }], image: { mimeType: "text/html", data: "<b>" } }, "10.1.0.2"));
    expect(bad.status).toBe(400);
  });
});
