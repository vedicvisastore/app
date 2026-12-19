/** Scripture reader, shopper side: saved verses (logged in). Reading itself is server-rendered from the cached chapter bundles. */
import { z } from "zod";
import { listBookmarks, MAX_BOOKMARKS, mergeBookmarks, setBookmark } from "../scripture/bookmarks";
import { protectedProcedure, router } from "../trpc";

const ref = z.object({ chapter: z.number().int().min(1).max(18), verse: z.number().int().min(0).max(78) });

export const scriptureRouter = router({
  bookmarks: protectedProcedure.query(({ ctx }) => listBookmarks(ctx.db, ctx.user.id)),
  setBookmark: protectedProcedure
    .input(ref.extend({ saved: z.boolean() }))
    .mutation(({ ctx, input }) => setBookmark(ctx.db, ctx.user.id, input, input.saved)),
  mergeBookmarks: protectedProcedure
    .input(z.object({ refs: z.array(ref).max(MAX_BOOKMARKS) }))
    .mutation(({ ctx, input }) => mergeBookmarks(ctx.db, ctx.user.id, input.refs)),
});
