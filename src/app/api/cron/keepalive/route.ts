import { NextResponse } from "next/server";
import { count } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { clientKey, rateLimit } from "@/lib/rate-limit";

/**
 * Daily database check, called by Vercel Cron (vercel.json, 04:00 UTC = 09:00 in Tashkent).
 * Free Supabase projects are paused after a period without activity, which takes the shop down;
 * one real query a day counts as activity. Reveals nothing but up/down. If CRON_SECRET is set in
 * Vercel, only calls signed with it are accepted (Vercel sends it automatically).
 */
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  if (!rateLimit(`keepalive:${clientKey(req)}`, 5, 60 * 1000).ok) {
    return NextResponse.json({ ok: false }, { status: 429 });
  }
  try {
    const db = await getDb();
    await db.select({ n: count() }).from(schema.products);
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[keepalive] database unreachable:", (e as Error).message);
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
