import { NextResponse } from "next/server";
import { z } from "zod";
import { catalog } from "@/features/catalog/repository";
import { submitInquiry } from "@/features/inquiries/service";
import { formatUZS } from "@/lib/format";
import { rejectNonJson } from "@/lib/http";
import { clientKey, limit } from "@/lib/rate-limit";

/**
 * "Buy in 1 click": the customer leaves only a phone (name optional) on a product page; the
 * request is saved as an inquiry (source quick_order) and goes to the managers by Telegram and
 * email, who call back to confirm fitment, delivery and payment. Product data comes from the
 * catalog, never from the client.
 */
const schema = z.object({
  locale: z.enum(["ru", "uz"]),
  productId: z.string().min(1).max(64),
  qty: z.number().int().min(1).max(99).default(1),
  phone: z.string().trim().regex(/^\+?[0-9\s\-()]{7,24}$/, "phone"),
  name: z.string().trim().max(80, "name").optional().or(z.literal("")),
  consent: z.literal(true, { message: "consent" }),
  website: z.string().max(0, "spam").optional().or(z.literal("")),
});

export async function POST(req: Request) {
  const bad = rejectNonJson(req);
  if (bad) return bad;
  if (!(await limit(`quick-order:${clientKey(req)}`, 5, 10 * 60 * 1000)).ok) {
    return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429 });
  }
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const i of parsed.error.issues) fields[String(i.path[0] ?? "form")] ??= i.message;
    if (fields.website === "spam") return NextResponse.json({ ok: true, id: "ignored" });
    return NextResponse.json({ ok: false, error: "validation", fields }, { status: 422 });
  }
  const v = parsed.data;
  const [product] = await catalog.getByIds([v.productId]);
  if (!product) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });

  const message = [
    `⚡ Заказ в 1 клик: ${product.title.ru}`,
    `Артикул: ${product.sku}${product.oemNumber ? `, OEM ${product.oemNumber}` : ""}`,
    `Количество: ${v.qty}`,
    `Цена на сайте: ${formatUZS(product.priceMinor, "ru")} за шт.`,
    "Перезвоните клиенту: подтвердить совместимость, доставку и оплату.",
  ].join("\n");

  try {
    const res = await submitInquiry(
      { locale: v.locale, name: v.name || (v.locale === "uz" ? "Mijoz (1 klik)" : "Клиент (1 клик)"), phone: v.phone, email: "", topic: "order", message, sku: product.sku },
      "quick_order",
    );
    return NextResponse.json({ ok: true, id: res.id });
  } catch (e) {
    console.error("[quick-order] failed", (e as Error).message);
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
