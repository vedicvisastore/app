CREATE TABLE "audit_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"actor_id" integer,
	"action" text NOT NULL,
	"entity" text NOT NULL,
	"entity_id" text,
	"detail" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "enquiry_notes" (
	"id" serial PRIMARY KEY NOT NULL,
	"enquiry_id" integer NOT NULL,
	"kind" text DEFAULT 'note' NOT NULL,
	"body" text NOT NULL,
	"follow_up_at" timestamp with time zone,
	"by_user_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "enquiry_status_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"enquiry_id" integer NOT NULL,
	"from_status" text,
	"to_status" text NOT NULL,
	"note" text,
	"by_user_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event_enquiries" (
	"id" serial PRIMARY KEY NOT NULL,
	"ref" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"status" text DEFAULT 'new' NOT NULL,
	"user_id" integer,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"whatsapp" text,
	"email" text,
	"event_type_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"event_type_names" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"date_mode" text NOT NULL,
	"event_date" text,
	"start_time" text,
	"duration_minutes" integer,
	"date_from" text,
	"date_to" text,
	"venue_name" text,
	"address" text,
	"city" text NOT NULL,
	"state" text NOT NULL,
	"pincode" text,
	"audience" text,
	"venue_type" text,
	"setting" text,
	"days" integer,
	"sound_available" text,
	"accommodation_by_client" text,
	"message" text,
	"consent_at" timestamp with time zone,
	"distance" jsonb,
	"notification_status" text DEFAULT 'pending' NOT NULL,
	"follow_up_at" timestamp with time zone,
	"seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_enquiries_ref_unique" UNIQUE("ref"),
	CONSTRAINT "event_enquiries_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "event_pricing_audit" (
	"id" serial PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"old_value" jsonb,
	"new_value" jsonb,
	"reason" text NOT NULL,
	"by_user_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event_pricing_rules" (
	"id" serial PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"effective_from" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event_quote_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"quote_id" integer NOT NULL,
	"position" integer NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"amount" integer,
	"status" text NOT NULL,
	"note" text,
	"override_reason" text
);
--> statement-breakpoint
CREATE TABLE "event_quotes" (
	"id" serial PRIMARY KEY NOT NULL,
	"enquiry_id" integer NOT NULL,
	"version" integer NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"inputs" jsonb NOT NULL,
	"rules_snapshot" jsonb NOT NULL,
	"result" jsonb NOT NULL,
	"internal_total" integer DEFAULT 0 NOT NULL,
	"proposed_total" integer,
	"final_total" integer,
	"complete" boolean DEFAULT false NOT NULL,
	"note" text,
	"created_by" integer,
	"approved_by" integer,
	"approved_at" timestamp with time zone,
	"shared_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "event_types" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"visible" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_types_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "notification_attempts" (
	"id" serial PRIMARY KEY NOT NULL,
	"job_id" integer NOT NULL,
	"ok" boolean NOT NULL,
	"error" text,
	"provider_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notification_jobs" (
	"id" serial PRIMARY KEY NOT NULL,
	"channel" text NOT NULL,
	"kind" text NOT NULL,
	"subject_id" integer NOT NULL,
	"dedupe_key" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	"provider_id" text,
	"sent_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "notification_jobs_dedupe_key_unique" UNIQUE("dedupe_key")
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiry_notes" ADD CONSTRAINT "enquiry_notes_enquiry_id_event_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."event_enquiries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiry_notes" ADD CONSTRAINT "enquiry_notes_by_user_id_users_id_fk" FOREIGN KEY ("by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiry_status_history" ADD CONSTRAINT "enquiry_status_history_enquiry_id_event_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."event_enquiries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "enquiry_status_history" ADD CONSTRAINT "enquiry_status_history_by_user_id_users_id_fk" FOREIGN KEY ("by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_enquiries" ADD CONSTRAINT "event_enquiries_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_pricing_audit" ADD CONSTRAINT "event_pricing_audit_by_user_id_users_id_fk" FOREIGN KEY ("by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_pricing_rules" ADD CONSTRAINT "event_pricing_rules_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_quote_items" ADD CONSTRAINT "event_quote_items_quote_id_event_quotes_id_fk" FOREIGN KEY ("quote_id") REFERENCES "public"."event_quotes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_quotes" ADD CONSTRAINT "event_quotes_enquiry_id_event_enquiries_id_fk" FOREIGN KEY ("enquiry_id") REFERENCES "public"."event_enquiries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_quotes" ADD CONSTRAINT "event_quotes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "event_quotes" ADD CONSTRAINT "event_quotes_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notification_attempts" ADD CONSTRAINT "notification_attempts_job_id_notification_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."notification_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_logs_entity_idx" ON "audit_logs" USING btree ("entity","entity_id","created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_actor_idx" ON "audit_logs" USING btree ("actor_id","created_at");--> statement-breakpoint
CREATE INDEX "enquiry_notes_enquiry_idx" ON "enquiry_notes" USING btree ("enquiry_id","created_at");--> statement-breakpoint
CREATE INDEX "enquiry_status_history_enquiry_idx" ON "enquiry_status_history" USING btree ("enquiry_id","created_at");--> statement-breakpoint
CREATE INDEX "event_enquiries_status_idx" ON "event_enquiries" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "event_enquiries_phone_idx" ON "event_enquiries" USING btree ("phone");--> statement-breakpoint
CREATE INDEX "event_enquiries_follow_idx" ON "event_enquiries" USING btree ("follow_up_at");--> statement-breakpoint
CREATE INDEX "event_pricing_rules_key_idx" ON "event_pricing_rules" USING btree ("key","effective_from");--> statement-breakpoint
CREATE INDEX "event_quote_items_quote_idx" ON "event_quote_items" USING btree ("quote_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "event_quotes_enquiry_version_idx" ON "event_quotes" USING btree ("enquiry_id","version");--> statement-breakpoint
CREATE INDEX "notification_attempts_job_idx" ON "notification_attempts" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "notification_jobs_due_idx" ON "notification_jobs" USING btree ("status","next_at");--> statement-breakpoint
CREATE INDEX "notification_jobs_subject_idx" ON "notification_jobs" USING btree ("kind","subject_id");--> statement-breakpoint
CREATE INDEX "notification_jobs_provider_idx" ON "notification_jobs" USING btree ("provider_id");--> statement-breakpoint
INSERT INTO "event_types" ("slug", "name", "description", "sort_order") VALUES
  ('bhajan-sandhya', 'Bhajan Sandhya', 'An evening of bhajans sung together: devotional songs to Krishna, Radha and Ram, sung in a calm, sit-down setting.', 10),
  ('sankirtan', 'Sankirtan', 'Congregational chanting of the Holy Names with harmonium, mridanga and kartals. Everyone present is invited to sing along.', 20),
  ('bhajan-jamming', 'Bhajan Jamming', 'A relaxed, informal session where bhajans and kirtan are sung and played together, with room for the audience to join in.', 30),
  ('bhajan-clubbing', 'Bhajan Clubbing', 'A high-energy kirtan set for a young crowd, with fuller sound and dancing. Devotional songs only, no alcohol.', 40),
  ('krishna-kirtan-concert', 'Krishna Kirtan Concert', 'A stage performance of Krishna kirtan for a seated audience, planned around your venue and sound.', 50),
  ('jagran', 'Jagran', 'A night-long programme of bhajans and kirtan. Usually runs much longer than an evening programme, so the timing is planned with you.', 60),
  ('krishna-leela-utsav', 'Krishna Leela Utsav', 'A festival programme around the pastimes of Krishna, with kirtan and bhajans. The format is planned with the organisers.', 70),
  ('janmashtami', 'Janmashtami', 'Kirtan and bhajans for Krishna Janmashtami, including the midnight celebration if you want it.', 80),
  ('temple-program', 'Temple Program', 'Kirtan for a temple festival, anniversary or regular programme, planned with the temple team.', 90),
  ('custom', 'Something Else', 'Have a different kind of programme in mind? Tell us about it and we will see how we can help.', 100);
