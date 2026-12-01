"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { QuoteLine } from "@/features/cart/quote";
import type { Locale } from "@/i18n/config";
import { formatUZS } from "@/lib/format";

/** Product ids the visitor opened, newest first. Only ids are kept; titles and prices come fresh from the server. */
const KEY = "gremu-viewed-v1";
const MAX = 12;

function readViewed(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length <= 64).slice(0, MAX) : [];
  } catch {
    return [];
  }
}

/** Put on a product page: remembers that this product was viewed. Renders nothing. */
export function TrackView({ id }: { id: string }) {
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify([id, ...readViewed().filter((x) => x !== id)].slice(0, MAX)));
    } catch {}
  }, [id]);
  return null;
}

const L = {
  ru: { title: "Вы смотрели", clear: "Очистить" },
  uz: { title: "Siz koʻrgansiz", clear: "Tozalash" },
} as const;

/** "Recently viewed" strip in the site's card style; hidden until there is something to show. */
export function RecentlyViewed({ locale, exclude, className = "" }: { locale: Locale; exclude?: string; className?: string }) {
  const [lines, setLines] = useState<QuoteLine[]>([]);

  useEffect(() => {
    const ids = readViewed().filter((x) => x !== exclude).slice(0, 8);
    if (!ids.length) return;
    const ctrl = new AbortController();
    fetch("/api/checkout/quote", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ locale, items: ids.map((id) => ({ id, qty: 1 })) }),
      signal: ctrl.signal,
    })
      .then((r) => r.json())
      .then((d) => {
        if (!d?.ok) return;
        const byId = new Map((d.quote.lines as QuoteLine[]).map((l) => [l.id, l]));
        setLines(ids.map((id) => byId.get(id)).filter((l): l is QuoteLine => Boolean(l)));
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [locale, exclude]);

  if (!lines.length) return null;
  const t = L[locale];
  return (
    <section className={`bg-paper-2 py-12 md:py-16 ${className}`} aria-labelledby="recent-title">
      <div className="wrap">
        <div className="flex items-end justify-between gap-4">
          <h2 id="recent-title" className="text-2xl font-medium tracking-[-0.03em] text-petrol-900">
            {t.title}
          </h2>
          <button
            type="button"
            onClick={() => {
              try {
                localStorage.removeItem(KEY);
              } catch {}
              setLines([]);
            }}
            className="min-h-9 text-sm text-muted hover:text-ink"
          >
            {t.clear}
          </button>
        </div>
        <ul className="mt-6 flex snap-x gap-3 overflow-x-auto pb-2 [scrollbar-width:thin]">
          {lines.map((l) => (
            <li key={l.id} className="w-56 shrink-0 snap-start">
              <Link href={`/${locale}/products/${l.slug}`} className="group block h-full overflow-hidden rounded-[22px] bg-paper ring-1 ring-line transition-shadow hover:shadow-md">
                <div className="relative aspect-[4/3] bg-paper-2">
                  {l.imageUrl && <Image src={l.imageUrl} alt="" fill sizes="224px" className="object-cover transition-transform duration-700 group-hover:scale-[1.04]" />}
                </div>
                <div className="p-4">
                  <p className="line-clamp-2 text-sm font-medium text-ink">{l.title}</p>
                  <p className="mono-num mt-1 text-xs text-muted">{l.sku}</p>
                  <p className="mono-num mt-2 text-petrol-900">{formatUZS(l.unitPriceMinor, locale)}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
