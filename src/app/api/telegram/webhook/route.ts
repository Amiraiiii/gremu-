import { NextResponse } from "next/server";
import { handleUpdate, type TgUpdate } from "@/features/telegram/bot";
import { telegramConfigured, webhookSecretOk } from "@/lib/telegram";

/**
 * Telegram webhook. Telegram signs every call with the secret set in setWebhook
 * (X-Telegram-Bot-Api-Secret-Token); anything else is rejected. Always answers 200 once the
 * update is accepted, so a failing AI call never makes Telegram retry the same message.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!telegramConfigured() || !webhookSecretOk(req.headers.get("x-telegram-bot-api-secret-token"))) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  let update: TgUpdate;
  try {
    update = (await req.json()) as TgUpdate;
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  try {
    await handleUpdate(update);
  } catch (e) {
    console.error("[telegram] update failed", update?.update_id, (e as Error).message);
  }
  return NextResponse.json({ ok: true });
}
