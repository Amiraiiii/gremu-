"use client";

import { useId, useState, type ReactNode } from "react";

/** Filters: always open beside the results on desktop, folded on phones so products come first. */
export function FilterDisclosure({ title, active, children }: { title: string; active: number; children: ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-[22px] bg-paper p-5 ring-1 ring-line max-lg:py-3 lg:sticky lg:top-28">
      <p className="hidden min-h-11 items-center text-lg font-medium text-petrol-900 lg:flex">{title}</p>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full items-center gap-3 text-lg font-medium text-petrol-900 lg:hidden"
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
          <circle cx="16" cy="7" r="2" />
          <circle cx="8" cy="17" r="2" />
        </svg>
        {title}
        {active > 0 && <span className="mono-num grid h-6 min-w-6 place-items-center rounded-full bg-petrol-900 px-1.5 text-xs text-cream">{active}</span>}
        <svg viewBox="0 0 24 24" className={`ml-auto size-5 text-muted transition-transform duration-300 ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="m6 9 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div id={id} className={`mt-4 max-lg:pb-2 ${open ? "" : "max-lg:hidden"}`}>
        {children}
      </div>
    </div>
  );
}
