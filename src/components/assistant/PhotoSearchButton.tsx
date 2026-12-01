"use client";

import type { Locale } from "@/i18n/config";
import { askAi } from "./AskAiButton";

const L = {
  ru: { button: "Найти по фото", hint: "Сфотографируйте деталь или номер на ней — AI-помощник найдёт её в каталоге" },
  uz: { button: "Foto boʻyicha topish", hint: "Qism yoki undagi raqamni suratga oling — AI-yordamchi uni katalogdan topadi" },
} as const;

/** Opens the AI assistant straight at the camera / photo picker. */
export function PhotoSearchButton({ locale }: { locale: Locale }) {
  const t = L[locale];
  return (
    <div className="mt-4 flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={() => askAi({ photo: true })}
        className="inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-medium text-cream ring-1 ring-cream/30 transition-colors hover:bg-white/10"
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M4 8h3l2-3h6l2 3h3v11H4z" strokeLinejoin="round" />
          <circle cx="12" cy="13" r="3.5" />
        </svg>
        {t.button}
      </button>
      <span className="text-sm text-cream/65">{t.hint}</span>
    </div>
  );
}
