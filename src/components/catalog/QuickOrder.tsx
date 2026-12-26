"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { Locale } from "@/i18n/config";

const PHONE_KEY = "gremu-phone";

const L = {
  ru: {
    button: "Купить в 1 клик",
    title: "Оставьте телефон — менеджер перезвонит",
    hint: "Подтвердит совместимость, доставку и оплату. Без регистрации и корзины.",
    phone: "Телефон",
    name: "Имя (необязательно)",
    qty: "Кол-во",
    send: "Жду звонка",
    sending: "Отправляем…",
    consent: "Нажимая кнопку, вы соглашаетесь с",
    policy: "политикой конфиденциальности",
    done: "Заявка принята! Менеджер скоро позвонит.",
    errPhone: "Проверьте номер телефона",
    errRate: "Слишком много заявок подряд. Попробуйте через несколько минут.",
    errServer: "Не получилось отправить. Попробуйте ещё раз.",
    close: "Закрыть",
  },
  uz: {
    button: "1 klikda sotib olish",
    title: "Telefoningizni qoldiring — menejer qoʻngʻiroq qiladi",
    hint: "Moslik, yetkazib berish va toʻlovni tasdiqlaydi. Roʻyxatdan oʻtish va savatsiz.",
    phone: "Telefon",
    name: "Ism (ixtiyoriy)",
    qty: "Soni",
    send: "Qoʻngʻiroqni kutaman",
    sending: "Yuborilmoqda…",
    consent: "Tugmani bosish orqali siz",
    policy: "maxfiylik siyosatiga rozilik bildirasiz",
    done: "Ariza qabul qilindi! Menejer tez orada qoʻngʻiroq qiladi.",
    errPhone: "Telefon raqamini tekshiring",
    errRate: "Juda koʻp ariza. Bir necha daqiqadan keyin urinib koʻring.",
    errServer: "Yuborib boʻlmadi. Qayta urinib koʻring.",
    close: "Yopish",
  },
} as const;

/**
 * "Buy in 1 click": phone only (remembered for next time), the manager calls back.
 * Uses the product page's existing button and field styles.
 */
export function QuickOrder({ productId, locale, disabled }: { productId: string; locale: Locale; disabled?: boolean }) {
  const t = L[locale];
  const id = useId();
  const [open, setOpen] = useState(false);
  const [phone, setPhone] = useState("+998 ");
  const [name, setName] = useState("");
  const [qty, setQty] = useState(1);
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<string | null>(null);
  const phoneRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(PHONE_KEY) ?? "null") as { phone?: string; name?: string } | null;
      if (saved?.phone) setPhone(saved.phone);
      if (saved?.name) setName(saved.name);
    } catch {}
  }, []);
  useEffect(() => {
    if (open) requestAnimationFrame(() => phoneRef.current?.focus());
  }, [open]);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (state === "sending") return;
    if (!/^\+?[0-9\s\-()]{9,24}$/.test(phone.trim())) {
      setError(t.errPhone);
      return;
    }
    setError(null);
    setState("sending");
    try {
      const website = (new FormData(e.currentTarget).get("website") as string) ?? "";
      const res = await fetch("/api/quick-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale, productId, qty, phone: phone.trim(), name: name.trim(), consent: true, website }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setState("done");
        try {
          localStorage.setItem(PHONE_KEY, JSON.stringify({ phone: phone.trim(), name: name.trim() }));
        } catch {}
        return;
      }
      setError(data.error === "rate_limited" ? t.errRate : data.error === "validation" ? t.errPhone : t.errServer);
    } catch {
      setError(t.errServer);
    }
    setState("idle");
  };

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={disabled}
        className="inline-flex h-14 grow items-center justify-center gap-2 rounded-full px-6 font-medium whitespace-nowrap text-petrol-900 ring-1 ring-line transition-colors hover:bg-paper-2 disabled:cursor-not-allowed disabled:opacity-45"
      >
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" strokeLinejoin="round" />
        </svg>
        {t.button}
      </button>
    );
  }

  if (state === "done") {
    return (
      <p role="status" className="w-full rounded-[18px] bg-paper-2 p-4 text-sm font-medium text-petrol-900 ring-1 ring-line">
        ✅ {t.done}
      </p>
    );
  }

  return (
    <form onSubmit={submit} className="grid w-full gap-3 rounded-[18px] bg-paper-2 p-4 ring-1 ring-line" aria-labelledby={`${id}-t`} noValidate>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p id={`${id}-t`} className="font-medium text-petrol-900">
            {t.title}
          </p>
          <p className="mt-1 text-sm text-ink-2">{t.hint}</p>
        </div>
        <button type="button" onClick={() => setOpen(false)} className="min-h-9 shrink-0 text-sm text-muted hover:text-ink" aria-label={t.close}>
          ✕
        </button>
      </div>
      <div className="grid grid-cols-[1fr_5.5rem] gap-2">
        <div>
          <label htmlFor={`${id}-p`} className="mb-1 block text-xs font-medium tracking-wider text-muted uppercase">
            {t.phone}
          </label>
          <input
            ref={phoneRef}
            id={`${id}-p`}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            aria-invalid={Boolean(error)}
            className="field"
          />
        </div>
        <div>
          <label htmlFor={`${id}-q`} className="mb-1 block text-xs font-medium tracking-wider text-muted uppercase">
            {t.qty}
          </label>
          <input
            id={`${id}-q`}
            type="number"
            min={1}
            max={99}
            inputMode="numeric"
            value={qty}
            onChange={(e) => setQty(Math.min(99, Math.max(1, Number(e.target.value) || 1)))}
            className="field"
          />
        </div>
      </div>
      <div>
        <label htmlFor={`${id}-n`} className="mb-1 block text-xs font-medium tracking-wider text-muted uppercase">
          {t.name}
        </label>
        <input id={`${id}-n`} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className="field" />
      </div>
      {/* Honeypot: hidden from people */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hidden" aria-hidden="true" />
      {error && (
        <p role="alert" className="text-sm text-bad">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={state === "sending"}
        className="inline-flex h-12 items-center justify-center rounded-full bg-petrol-900 px-6 font-medium text-cream transition-colors hover:bg-petrol-700 disabled:opacity-60"
      >
        {state === "sending" ? t.sending : t.send}
      </button>
      <p className="text-xs text-muted">
        {t.consent}{" "}
        <Link href={`/${locale}/privacy`} className="underline underline-offset-2">
          {t.policy}
        </Link>
      </p>
    </form>
  );
}
