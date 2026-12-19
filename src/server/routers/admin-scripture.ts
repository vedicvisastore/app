/**
 * Admin → Scriptures: Gita progress, chapter and verse editors, review workflow.
 * Uses adminProcedure for now; every procedure goes through `contentProcedure` so a future `content` permission
 * (Content Editor role) only needs this one line changed. Mutations clear the store cache (adminProcedure).
 */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { LANGS, MAX_EXPLANATION, MAX_TRANSLATION, MAX_WORDS, TEXT_KINDS } from "@/lib/scripture";
import { TEXT_ACTIONS } from "@/lib/scripture-review";
import { changeTexts, editSanskrit, gitaChapterAdmin, gitaProgress, gitaVerseAdmin, publishApproved, ScriptureError, setVerified, verifyChapter } from "../scripture/admin";
import { adminProcedure, router } from "../trpc";

const contentProcedure = adminProcedure;

const asBadRequest = (e: unknown): never => {
  if (e instanceof ScriptureError) throw new TRPCError({ code: "BAD_REQUEST", message: e.message });
  throw e;
};
const chapter = z.number().int().min(1).max(18);
const verse = z.number().int().min(0).max(78);
const word = z.object({ sa: z.string().max(120), meaning: z.string().max(300) });

export const scriptureAdminRouter = router({
  progress: contentProcedure.query(({ ctx }) => gitaProgress(ctx.db)),
  chapter: contentProcedure.input(z.object({ chapter })).query(({ ctx, input }) => gitaChapterAdmin(ctx.db, input.chapter).catch(asBadRequest)),
  verse: contentProcedure.input(z.object({ chapter, verse })).query(({ ctx, input }) => gitaVerseAdmin(ctx.db, input.chapter, input.verse).catch(asBadRequest)),
  changeTexts: contentProcedure
    .input(
      z.object({
        chapter,
        verse: verse.nullable(),
        lang: z.enum(LANGS),
        action: z.enum(TEXT_ACTIONS),
        items: z
          .array(
            z.object({
              kind: z.enum(TEXT_KINDS),
              body: z.string().max(MAX_EXPLANATION, `Keep it under ${MAX_EXPLANATION} letters.`),
              words: z.array(word).max(MAX_WORDS, `At most ${MAX_WORDS} words.`),
            }),
          )
          .min(1)
          .max(3)
          .refine((items) => items.every((i) => i.kind !== "translation" || i.body.length <= MAX_TRANSLATION), `Keep the translation under ${MAX_TRANSLATION} letters.`),
      }),
    )
    .mutation(({ ctx, input }) => changeTexts(ctx.db, ctx.user.id, input).catch(asBadRequest)),
  editSanskrit: contentProcedure
    .input(
      z.object({
        chapter,
        verse,
        sanskrit: z.string().trim().min(4, "The verse can't be empty.").max(1000),
        speaker: z.string().max(60).nullable(),
        reason: z.string().trim().min(5, "Say why you changed it (at least 5 letters).").max(500),
      }),
    )
    .mutation(({ ctx, input }) => editSanskrit(ctx.db, ctx.user.id, input).catch(asBadRequest)),
  setVerified: contentProcedure
    .input(z.object({ chapter, verse, verified: z.boolean(), note: z.string().max(1000).nullable() }))
    .mutation(({ ctx, input }) => setVerified(ctx.db, ctx.user.id, input).catch(asBadRequest)),
  verifyChapter: contentProcedure
    .input(z.object({ chapter, note: z.string().trim().min(5, "Say what you checked it against.").max(500) }))
    .mutation(({ ctx, input }) => verifyChapter(ctx.db, ctx.user.id, input).catch(asBadRequest)),
  publishApproved: contentProcedure.input(z.object({ chapter })).mutation(({ ctx, input }) => publishApproved(ctx.db, ctx.user.id, input.chapter).catch(asBadRequest)),
});
