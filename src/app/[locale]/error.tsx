"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const T = {
  ru: { title: "Страница временно недоступна", text: "Неполадка на нашей стороне. Попробуйте ещё раз через минуту — корзина сохранится.", retry: "Попробовать ещё раз", home: "На главную" },
  uz: { title: "Sahifa vaqtincha ishlamayapti", text: "Nosozlik biz tomonda. Bir daqiqadan soʻng qayta urinib koʻring — savat saqlanib qoladi.", retry: "Qayta urinish", home: "Bosh sahifa" },
} as const;

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const locale = usePathname()?.startsWith("/uz") ? "uz" : "ru";
  const t = T[locale];
  return (
    <section className="bg-brand flex min-h-[80svh] items-center text-cream">
      <div className="wrap py-32">
        <h1 className="display-lg max-w-[16ch]">{t.title}</h1>
        <p className="mt-6 max-w-[48ch] text-lg text-cream/75">{t.text}</p>
        <div className="mt-8 flex flex-wrap items-center gap-4">
          <button type="button" onClick={reset} className="pill-cta">
            <span className="pill-label">{t.retry}</span>
          </button>
          <Link href={`/${locale}`} className="btn btn-ghost min-h-14">
            {t.home}
          </Link>
        </div>
      </div>
    </section>
  );
}
