/**
 * Apply database migrations once (production deploys run this before `next build`).
 *   npm run db:migrate
 * Uses DATABASE_URL; without it, the embedded PGlite in .data/pglite.
 */
process.env.DB_AUTO_MIGRATE = "1";

async function main() {
  // On Vercel the embedded fallback DB can never work; say what is actually missing.
  if (process.env.VERCEL && !process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set in this Vercel project (Settings → Environment Variables). Import .env.vercel there.");
    process.exit(1);
  }
  const { getDb } = await import("../src/lib/db");
  await getDb();
  console.log(`Migrations applied (${process.env.DATABASE_URL ? "PostgreSQL" : "PGlite"}).`);
  process.exit(0);
}

main().catch((e) => {
  const err = e as Error & { cause?: { message?: string; code?: string } };
  console.error("Migration failed:", err.message, err.cause ? `— ${err.cause.code ?? ""} ${err.cause.message ?? ""}` : "");
  process.exit(1);
});
