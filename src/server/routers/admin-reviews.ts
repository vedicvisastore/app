/** Admin → Reviews: moderate shopper reviews, add real reviews received elsewhere, Demo rows for layout tests. */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { ADMIN_SOURCES, HIDE_REASONS, REVIEW_BODY_MAX, REVIEW_BODY_MIN, REVIEW_NAME_MAX, REVIEW_PHOTOS_MAX, REVIEW_SOURCES, REVIEW_TITLE_MAX } from "@/lib/reviews";
import {
  addReceivedReview,
  adminReviews,
  approveReview,
  deleteDemoReviews,
  deleteReview,
  editReceivedReview,
  hideReview,
  pendingReviewCount,
  pinReview,
  removeReviewPhoto,
  ReviewError,
} from "../reviews";
import { getSettings, saveSettings } from "../settings";
import { adminProcedure, router } from "../trpc";

const asBadRequest = (e: unknown): never => {
  if (e instanceof ReviewError) throw new TRPCError({ code: "BAD_REQUEST", message: e.message });
  throw e;
};
const id = z.object({ id: z.number().int().positive() });
const received = z.object({
  productId: z.number().int().positive("Pick a product."),
  name: z.string().trim().min(1, "Write the customer’s name.").max(REVIEW_NAME_MAX),
  rating: z.number().int().min(1, "Pick 1 to 5 stars.").max(5),
  title: z.string().trim().max(REVIEW_TITLE_MAX).optional(),
  body: z.string().trim().min(REVIEW_BODY_MIN, `Write at least ${REVIEW_BODY_MIN} letters.`).max(REVIEW_BODY_MAX),
  images: z.array(z.string().max(300)).max(REVIEW_PHOTOS_MAX, `Add at most ${REVIEW_PHOTOS_MAX} photos.`).optional(),
  source: z.enum(ADMIN_SOURCES, "Pick where the review came from."),
  receivedAt: z.coerce.date(),
});

export const reviewsAdminRouter = router({
  list: adminProcedure
    .input(
      z.object({
        view: z.enum(["pending", "approved", "hidden", "all"]),
        productId: z.number().int().positive().optional(),
        rating: z.number().int().min(1).max(5).optional(),
        source: z.enum(REVIEW_SOURCES).optional(),
        page: z.number().int().min(1).default(1),
        pageSize: z.number().int().min(10).max(100).default(25),
      }),
    )
    .query(({ ctx, input }) => adminReviews(ctx.db, input)),
  pendingCount: adminProcedure.query(({ ctx }) => pendingReviewCount(ctx.db)),
  autoPublish: adminProcedure.query(async ({ ctx }) => (await getSettings(ctx.db)).reviewsAutoPublish),
  setAutoPublish: adminProcedure.input(z.object({ on: z.boolean() })).mutation(async ({ ctx, input }) => {
    await saveSettings(ctx.db, { reviewsAutoPublish: input.on });
    return { ok: true };
  }),
  approve: adminProcedure.input(id).mutation(async ({ ctx, input }) => {
    await approveReview(ctx.db, input.id).catch(asBadRequest);
    return { ok: true };
  }),
  hide: adminProcedure.input(id.extend({ reason: z.enum(HIDE_REASONS, "Pick a reason.") })).mutation(async ({ ctx, input }) => {
    await hideReview(ctx.db, input.id, input.reason).catch(asBadRequest);
    return { ok: true };
  }),
  pin: adminProcedure.input(id.extend({ pinned: z.boolean() })).mutation(async ({ ctx, input }) => {
    await pinReview(ctx.db, input.id, input.pinned).catch(asBadRequest);
    return { ok: true };
  }),
  add: adminProcedure.input(received).mutation(async ({ ctx, input }) => ({ id: await addReceivedReview(ctx.db, input).catch(asBadRequest) })),
  edit: adminProcedure.input(received.extend({ id: z.number().int().positive() })).mutation(async ({ ctx, input }) => {
    const { id: rid, ...rest } = input;
    await editReceivedReview(ctx.db, rid, rest).catch(asBadRequest);
    return { ok: true };
  }),
  remove: adminProcedure.input(id).mutation(async ({ ctx, input }) => {
    await deleteReview(ctx.db, input.id).catch(asBadRequest);
    return { ok: true };
  }),
  /** Take one photo off a review (abuse, personal details). The file is deleted when nothing else uses it. */
  removePhoto: adminProcedure.input(id.extend({ url: z.string().max(300) })).mutation(async ({ ctx, input }) => {
    await removeReviewPhoto(ctx.db, input.id, input.url).catch(asBadRequest);
    return { ok: true };
  }),
  removeDemo: adminProcedure.mutation(async ({ ctx }) => ({ removed: await deleteDemoReviews(ctx.db) })),
});
