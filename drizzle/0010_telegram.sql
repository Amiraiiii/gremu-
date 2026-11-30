ALTER TABLE "orders" ADD COLUMN "telegram_chat_id" bigint;--> statement-breakpoint
CREATE INDEX "orders_telegram_idx" ON "orders" USING btree ("telegram_chat_id");--> statement-breakpoint
CREATE TABLE "telegram_chats" (
	"chat_id" bigint PRIMARY KEY NOT NULL,
	"locale" text DEFAULT 'ru' NOT NULL,
	"history" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
ALTER TABLE "telegram_chats" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE "telegram_chats" FROM %I', r);
    END IF;
  END LOOP;
END $$;
