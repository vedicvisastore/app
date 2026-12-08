/** Store side of product reviews: read published ones, and logged-in buyers write or edit their own. */
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { REVIEW_BODY_MAX, REVIEW_BODY_MIN, REVIEW_PHOTOS_MAX, REVIEW_TITLE_MAX } from "@/lib/reviews";
import { enforce, LIMITS } from "../rate-limit";
import { moreReviews, myReview, productReviewData, ReviewError, submitReview } from "../reviews";
import { protectedProcedure, publicProcedure, router } from "../trpc";

const asBadRequest = (e: unknown): never => {
  if (e instanceof ReviewError) throw new TRPCError({ code: "BAD_REQUEST", message: e.message });
  throw e;
};

export const reviewsRouter = router({
  /** Average, count, histogram and the first page (product page, server rendered). */
  summary: publicProcedure.input(z.object({ productId: z.number().int().positive() })).query(({ ctx, input }) => productReviewData(ctx.db, input.productId)),
  list: publicProcedure
    .input(z.object({ productId: z.number().int().positive(), offset: z.number().int().min(0).max(5000) }))
    .query(({ ctx, input }) => moreReviews(ctx.db, input.productId, input.offset)),
  mine: protectedProcedure.input(z.object({ productId: z.number().int().positive() })).query(({ ctx, input }) => myReview(ctx.db, ctx.user.id, input.productId)),
  submit: protectedProcedure
    .input(
      z.object({
        productId: z.number().int().positive(),
        rating: z.number().int().min(1, "Pick 1 to 5 stars.").max(5, "Pick 1 to 5 stars."),
        title: z.string().trim().max(REVIEW_TITLE_MAX, `Keep the title under ${REVIEW_TITLE_MAX} letters.`).optional(),
        body: z
          .string()
          .trim()
          .min(REVIEW_BODY_MIN, `Write at least ${REVIEW_BODY_MIN} letters.`)
          .max(REVIEW_BODY_MAX, `Keep it under ${REVIEW_BODY_MAX} letters.`),
        /** Photo URLs from /api/review-photo (checked on the server: own uploads only). Omitted = unchanged. */
        images: z.array(z.string().max(300)).max(REVIEW_PHOTOS_MAX, `Add at most ${REVIEW_PHOTOS_MAX} photos.`).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      await enforce(LIMITS.reviewUser, String(ctx.user.id), "You’ve sent a lot of reviews just now. Please try again in an hour.");
      return submitReview(ctx.db, { id: ctx.user.id, name: ctx.user.name ?? null }, input).catch(asBadRequest);
    }),
});
