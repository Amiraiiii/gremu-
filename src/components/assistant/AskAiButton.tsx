"use client";

/** Opens the AI assistant and asks a question in one tap (the widget listens for this event). */
export const ASK_EVENT = "gremu:ask-ai";
export type AskDetail = { text?: string; photo?: boolean };

export function askAi(detail: AskDetail) {
  window.dispatchEvent(new CustomEvent<AskDetail>(ASK_EVENT, { detail }));
}

export function AskAiButton({ label, question, className }: { label: string; question: string; className?: string }) {
  return (
    <button
      type="button"
      onClick={() => askAi({ text: question })}
      className={
        className ??
        "inline-flex h-14 grow items-center justify-center gap-2 rounded-full px-6 font-medium whitespace-nowrap text-petrol-900 ring-1 ring-line transition-colors hover:bg-paper-2"
      }
    >
      <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1" strokeLinecap="round" />
      </svg>
      {label}
    </button>
  );
}
