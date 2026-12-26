"use client";

/** Last resort when the layout itself fails: plain branded page, no data or fonts needed. */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="ru">
      <body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, boxSizing: "border-box", background: "linear-gradient(140deg, #3a5a63, #0c1b21 60%)", color: "#f3ead9", fontFamily: "system-ui, sans-serif", textAlign: "center" }}>
        <div>
          {/* eslint-disable-next-line @next/next/no-img-element -- must work without the app shell */}
          <img src="/brand/gremu-logo.png" alt="gremu" width={220} height={53} />
          <h1 style={{ fontWeight: 500, fontSize: "clamp(1.7rem, 6vw, 2.8rem)", margin: "32px 0 12px" }}>Сайт временно недоступен</h1>
          <p style={{ opacity: 0.8, margin: "0 0 28px" }}>Обновите страницу через минуту. Sahifani bir daqiqadan soʻng yangilang.</p>
          <button type="button" onClick={reset} style={{ minHeight: 52, padding: "0 28px", borderRadius: 999, border: 0, background: "#f3ead9", color: "#14252c", font: "500 1.05rem system-ui", cursor: "pointer" }}>
            Обновить · Yangilash
          </button>
        </div>
      </body>
    </html>
  );
}
