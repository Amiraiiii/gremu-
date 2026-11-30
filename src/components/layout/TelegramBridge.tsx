"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { telegramWebApp, type TelegramWebApp } from "@/lib/telegram/client";

const SDK = "https://telegram.org/js/telegram-web-app.js";
const HEADER = "#0c1b21"; // petrol-950, the site header

/**
 * Telegram Mini App mode. The boot script marks <html class="in-tg"> when the page was opened
 * from the bot; only then the Telegram SDK is loaded, the app goes full height, and Telegram's
 * own Back button replaces browser navigation. On the normal website this renders nothing.
 */
export function TelegramBridge({ locale }: { locale: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const [wa, setWa] = useState<TelegramWebApp | null>(null);

  useEffect(() => {
    if (!document.documentElement.classList.contains("in-tg")) return;
    const start = () => {
      const app = telegramWebApp();
      if (!app) return;
      app.ready();
      app.expand();
      app.disableVerticalSwipes?.(); // page scroll must not close the app
      app.setHeaderColor?.(HEADER);
      app.setBackgroundColor?.(HEADER);
      app.setBottomBarColor?.(HEADER);
      setWa(app);
    };
    if (telegramWebApp()) return start();
    let s = document.querySelector<HTMLScriptElement>(`script[src="${SDK}"]`);
    if (!s) {
      s = document.createElement("script");
      s.src = SDK;
      s.async = true;
      document.head.appendChild(s);
    }
    s.addEventListener("load", start, { once: true });
  }, []);

  // Telegram's Back button: everywhere except the shop's home page.
  useEffect(() => {
    if (!wa) return;
    const home = pathname === `/${locale}` || pathname === "/";
    const back = () => (window.history.length > 1 ? router.back() : router.push(`/${locale}`));
    if (home) wa.BackButton.hide();
    else wa.BackButton.show();
    wa.BackButton.onClick(back);
    return () => wa.BackButton.offClick(back);
  }, [wa, pathname, locale, router]);

  return null;
}
