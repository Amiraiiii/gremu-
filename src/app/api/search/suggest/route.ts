import { NextResponse } from "next/server";
import { catalog } from "@/features/catalog/repository";
import { clientKey, rateLimit } from "@/lib/rate-limit";

/** Search-as-you-type: up to 6 catalog matches for a query of 2+ characters. Read-only. */
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
  const locale = url.searchParams.get("locale") === "uz" ? "uz" : "ru";
  if (q.length < 2) return NextResponse.json({ ok: true, items: [] });
  // In-memory limiter: generous for typing, still stops scraping loops.
  if (!rateLimit(`suggest:${clientKey(req)}`, 120, 60 * 1000).ok) {
    return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429 });
  }
  const res = await catalog.search({ q, page: 1 });
  const items = res.items.slice(0, 6).map((p) => ({
    slug: p.slug,
    title: p.title[locale],
    sku: p.sku,
    oem: p.oemNumber,
    priceMinor: p.priceMinor,
    imageUrl: p.imageUrl ?? null,
  }));
  return NextResponse.json({ ok: true, items, total: res.total }, { headers: { "Cache-Control": "private, max-age=30" } });
}
