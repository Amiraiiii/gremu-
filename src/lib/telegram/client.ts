/** Browser side of the Telegram Mini App (the SDK script is loaded by TelegramBridge). */

type WebAppButton = { show(): void; hide(): void; onClick(cb: () => void): void; offClick(cb: () => void): void };
export type TelegramWebApp = {
  initData: string;
  initDataUnsafe?: { user?: { first_name?: string; language_code?: string } };
  colorScheme?: "light" | "dark";
  ready(): void;
  expand(): void;
  disableVerticalSwipes?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  setBottomBarColor?: (color: string) => void;
  BackButton: WebAppButton;
  HapticFeedback?: { impactOccurred(style: "light" | "medium"): void; notificationOccurred(t: "success" | "error"): void };
};

export function telegramWebApp(): TelegramWebApp | null {
  if (typeof window === "undefined") return null;
  const wa = (window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }).Telegram?.WebApp;
  return wa && wa.initData ? wa : null;
}

/** Signed launch data to send with an order, or undefined outside Telegram. */
export function telegramInitData(): string | undefined {
  return telegramWebApp()?.initData || undefined;
}
