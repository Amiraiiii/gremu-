ALTER TABLE "telegram_chats" ADD COLUMN "mode" text DEFAULT 'ai' NOT NULL;--> statement-breakpoint
ALTER TABLE "telegram_chats" ADD COLUMN "role" text DEFAULT 'customer' NOT NULL;--> statement-breakpoint
ALTER TABLE "telegram_chats" ADD COLUMN "username" text;--> statement-breakpoint
ALTER TABLE "telegram_chats" ADD COLUMN "first_name" text;--> statement-breakpoint
CREATE INDEX "telegram_chats_role_idx" ON "telegram_chats" USING btree ("role");--> statement-breakpoint
CREATE TABLE "telegram_relays" (
	"manager_chat_id" bigint NOT NULL,
	"manager_message_id" integer NOT NULL,
	"client_chat_id" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "telegram_relays_pk" PRIMARY KEY ("manager_chat_id", "manager_message_id")
);--> statement-breakpoint
ALTER TABLE "telegram_relays" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON TABLE "telegram_relays" FROM %I', r);
    END IF;
  END LOOP;
END $$;
