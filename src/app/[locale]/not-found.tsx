"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowRight } from "@/components/ui/icons";

const T = {
  ru: { title: "Страница не найдена", text: "Возможно, адрес изменился или в нём опечатка. Найдите деталь в каталоге или по номеру.", catalog: "Перейти в каталог", search: "Поиск по номеру" },
  uz: { title: "Sahifa topilmadi", text: "Manzil oʻzgargan yoki xato yozilgan boʻlishi mumkin. Qismni katalogdan yoki raqam boʻyicha toping.", catalog: "Katalogga oʻtish", search: "Raqam boʻyicha qidirish" },
} as const;

export default function NotFound() {
  const locale = usePathname()?.startsWith("/uz") ? "uz" : "ru";
  const t = T[locale];
  return (
    <section className="bg-brand flex min-h-[80svh] items-center text-cream">
      <div className="wrap py-32">
        <p className="mono-num text-glow">404</p>
        <h1 className="display-lg mt-4 max-w-[14ch]">{t.title}</h1>
        <p className="mt-6 max-w-[48ch] text-lg text-cream/75">{t.text}</p>
        <div className="mt-8 flex flex-wrap items-center gap-4">
          <Link href={`/${locale}/catalog`} className="pill-cta">
            <span className="pill-label">{t.catalog}</span>
            <span className="pill-circle" aria-hidden="true">
              <ArrowRight className="size-5" />
            </span>
          </Link>
          <Link href={`/${locale}/search`} className="btn btn-ghost min-h-14">
            {t.search}
          </Link>
        </div>
      </div>
    </section>
  );
}
