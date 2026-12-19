CREATE TABLE "scripture_bookmarks" (
	"user_id" integer NOT NULL,
	"verse_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "scripture_bookmarks_user_id_verse_id_pk" PRIMARY KEY("user_id","verse_id")
);
--> statement-breakpoint
CREATE TABLE "scripture_chapters" (
	"id" serial PRIMARY KEY NOT NULL,
	"section_id" integer NOT NULL,
	"number" integer NOT NULL,
	"title_sa" text NOT NULL,
	"title_iast" text NOT NULL,
	"title_en" text NOT NULL,
	"title_hi" text NOT NULL,
	"verse_count" integer NOT NULL,
	"colophon_sa" text,
	"source_url" text,
	"source_revision" integer
);
--> statement-breakpoint
CREATE TABLE "scripture_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"chapter_id" integer NOT NULL,
	"verse_id" integer,
	"text_id" integer,
	"action" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"reason" text,
	"user_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scripture_sections" (
	"id" serial PRIMARY KEY NOT NULL,
	"scripture_id" integer NOT NULL,
	"number" integer NOT NULL,
	"title_sa" text,
	"title_en" text,
	"title_hi" text
);
--> statement-breakpoint
CREATE TABLE "scripture_texts" (
	"id" serial PRIMARY KEY NOT NULL,
	"chapter_id" integer NOT NULL,
	"verse_id" integer,
	"lang" text NOT NULL,
	"kind" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"words" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"published_body" text,
	"published_words" jsonb,
	"published_at" timestamp with time zone,
	"source_note" text,
	"author_id" integer,
	"reviewer_id" integer,
	"approved_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scripture_verses" (
	"id" serial PRIMARY KEY NOT NULL,
	"chapter_id" integer NOT NULL,
	"number" integer NOT NULL,
	"numbered" boolean DEFAULT true NOT NULL,
	"speaker_sa" text,
	"sanskrit" text NOT NULL,
	"iast" text NOT NULL,
	"sanskrit_verified" boolean DEFAULT false NOT NULL,
	"verified_by" integer,
	"verified_at" timestamp with time zone,
	"check_note" text,
	"source" text DEFAULT 'wikisource-sa' NOT NULL,
	"source_revision" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scriptures" (
	"id" serial PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"title_en" text NOT NULL,
	"title_hi" text NOT NULL,
	"title_sa" text NOT NULL,
	"state" text DEFAULT 'coming_soon' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"source_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "scriptures_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "scripture_bookmarks" ADD CONSTRAINT "scripture_bookmarks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scripture_bookmarks" ADD CONSTRAINT "scripture_bookmarks_verse_id_scripture_verses_id_fk" FOREIGN KEY ("verse_id") REFERENCES "public"."scripture_verses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scripture_chapters" ADD CONSTRAINT "scripture_chapters_section_id_scripture_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."scripture_sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scripture_history" ADD CONSTRAINT "scripture_history_chapter_id_scripture_chapters_id_fk" FOREIGN KEY ("chapter_id") REFERENCES "public"."scripture_chapters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scripture_history" ADD CONSTRAINT "scripture_history_verse_id_scripture_verses_id_fk" FOREIGN KEY ("verse_id") REFERENCES "public"."scripture_verses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scripture_history" ADD CONSTRAINT "scripture_history_text_id_scripture_texts_id_fk" FOREIGN KEY ("text_id") REFERENCES "public"."scripture_texts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scripture_history" ADD CONSTRAINT "scripture_history_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scripture_sections" ADD CONSTRAINT "scripture_sections_scripture_id_scriptures_id_fk" FOREIGN KEY ("scripture_id") REFERENCES "public"."scriptures"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scripture_texts" ADD CONSTRAINT "scripture_texts_chapter_id_scripture_chapters_id_fk" FOREIGN KEY ("chapter_id") REFERENCES "public"."scripture_chapters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scripture_texts" ADD CONSTRAINT "scripture_texts_verse_id_scripture_verses_id_fk" FOREIGN KEY ("verse_id") REFERENCES "public"."scripture_verses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scripture_texts" ADD CONSTRAINT "scripture_texts_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scripture_texts" ADD CONSTRAINT "scripture_texts_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scripture_verses" ADD CONSTRAINT "scripture_verses_chapter_id_scripture_chapters_id_fk" FOREIGN KEY ("chapter_id") REFERENCES "public"."scripture_chapters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scripture_verses" ADD CONSTRAINT "scripture_verses_verified_by_users_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "scripture_chapters_num_idx" ON "scripture_chapters" USING btree ("section_id","number");--> statement-breakpoint
CREATE INDEX "scripture_history_verse_idx" ON "scripture_history" USING btree ("verse_id","created_at");--> statement-breakpoint
CREATE INDEX "scripture_history_chapter_idx" ON "scripture_history" USING btree ("chapter_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "scripture_sections_num_idx" ON "scripture_sections" USING btree ("scripture_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "scripture_texts_verse_idx" ON "scripture_texts" USING btree ("verse_id","lang","kind") WHERE "scripture_texts"."verse_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "scripture_texts_chapter_idx" ON "scripture_texts" USING btree ("chapter_id","lang","kind") WHERE "scripture_texts"."verse_id" is null;--> statement-breakpoint
CREATE INDEX "scripture_texts_chapter_status_idx" ON "scripture_texts" USING btree ("chapter_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "scripture_verses_num_idx" ON "scripture_verses" USING btree ("chapter_id","number");