"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Locale } from "@/i18n/config";
import { formatUZS } from "@/lib/format";
import { SearchIcon } from "@/components/ui/icons";

type Item = { slug: string; title: string; sku: string; oem: string | null; priceMinor: number; imageUrl: string | null };

const L = {
  ru: { all: (n: number) => `Все результаты (${n})`, none: "Ничего не нашли — нажмите «Найти» или спросите AI-помощника" },
  uz: { all: (n: number) => `Barcha natijalar (${n})`, none: "Hech narsa topilmadi — «Qidirish»ni bosing yoki AI-yordamchidan soʻrang" },
} as const;

/**
 * The search page input with suggestions while typing (same look as before). Works as a plain
 * GET form field without JavaScript; with it, matches appear after 2 characters and arrow keys
 * + Enter open a product directly.
 */
export function SearchSuggest({ locale, defaultValue, placeholder, inputId }: { locale: Locale; defaultValue: string; placeholder: string; inputId: string }) {
  const router = useRouter();
  const listId = useId();
  const [q, setQ] = useState(defaultValue);
  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState(0);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [loaded, setLoaded] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<{ top: number; left: number; width: number } | null>(null);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) {
      setItems([]);
      setLoaded(false);
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search/suggest?locale=${locale}&q=${encodeURIComponent(term)}`, { signal: ctrl.signal })
        .then((r) => r.json())
        .then((d) => {
          if (!d?.ok) return;
          setItems(d.items);
          setTotal(d.total ?? d.items.length);
          setActive(-1);
          setLoaded(true);
        })
        .catch(() => {});
    }, 180);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q, locale]);

  useEffect(() => {
    const close = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !pop.current?.contains(t)) setOpen(false);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, []);

  const show = open && q.trim().length >= 2 && loaded;
  const t = L[locale];

  // The hero clips its overflow, so the list is drawn in a portal, pinned under the field.
  useLayoutEffect(() => {
    if (!show) return;
    const place = () => {
      const r = box.current?.getBoundingClientRect();
      if (r) setRect({ top: r.bottom + 8, left: r.left, width: r.width });
    };
    place();
    window.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [show]);

  return (
    <div ref={box} className="relative flex-1">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted" />
      <input
        id={inputId}
        name="q"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (!show || !items.length) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => (a + 1) % items.length);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => (a <= 0 ? items.length - 1 : a - 1));
          } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault();
            router.push(`/${locale}/products/${items[active].slug}`);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-expanded={show}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        className="h-14 w-full rounded-full bg-paper pr-4 pl-12 text-ink outline-none focus-visible:ring-2 focus-visible:ring-focus"
      />
      {show && rect && createPortal(
        <div
          ref={pop}
          style={{ position: "fixed", top: rect.top, left: rect.left, width: rect.width }}
          className="z-[60] overflow-hidden rounded-[22px] bg-paper text-ink shadow-xl ring-1 ring-line"
        >
          {items.length ? (
            <ul id={listId} role="listbox" className="max-h-[min(420px,60svh)] overflow-y-auto py-2">
              {items.map((it, i) => (
                <li key={it.slug} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
                  <a
                    href={`/${locale}/products/${it.slug}`}
                    onMouseEnter={() => setActive(i)}
                    className={`flex items-center gap-3 px-4 py-2.5 transition-colors ${i === active ? "bg-paper-2" : ""}`}
                  >
                    <span className="relative size-12 shrink-0 overflow-hidden rounded-xl bg-paper-2 ring-1 ring-line">
                      {it.imageUrl && (
                        // eslint-disable-next-line @next/next/no-img-element -- small thumbnail in a live list
                        <img src={it.imageUrl} alt="" className="size-full object-cover" loading="lazy" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{it.title}</span>
                      <span className="mono-num block truncate text-xs text-muted">
                        {it.sku}
                        {it.oem && it.oem !== it.sku ? ` · OEM ${it.oem}` : ""}
                      </span>
                    </span>
                    <span className="mono-num shrink-0 text-sm text-petrol-800">{formatUZS(it.priceMinor, locale)}</span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-4 py-4 text-sm text-ink-2">{t.none}</p>
          )}
          {total > items.length && (
            <button
              type="button"
              onClick={() => box.current?.closest("form")?.requestSubmit()}
              className="w-full border-t border-line px-4 py-3 text-left text-sm font-medium text-petrol-700 hover:bg-paper-2"
            >
              {t.all(total)} →
            </button>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}
