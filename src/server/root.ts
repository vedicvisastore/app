import { adminRouter } from "./routers/admin";
import { accountRouter, alertsRouter, assistantRouter, authRouter, cartRouter, catalogRouter, checkoutRouter, pincodeRouter, supportRouter, trackRouter } from "./routers/store";
import { supportAdminRouter } from "./routers/admin-support";
import { adminMenuRouter } from "./routers/admin-menu";
import { reviewsAdminRouter } from "./routers/admin-reviews";
import { reviewsRouter } from "./routers/reviews";
import { eventsRouter } from "./routers/events";
import { eventsAdminRouter } from "./routers/admin-events";
import { createCallerFactory, router } from "./trpc";

export const appRouter = router({
  auth: authRouter,
  catalog: catalogRouter,
  cart: cartRouter,
  pincode: pincodeRouter,
  account: accountRouter,
  checkout: checkoutRouter,
  track: trackRouter,
  alerts: alertsRouter,
  support: supportRouter,
  assistant: assistantRouter,
  reviews: reviewsRouter,
  events: eventsRouter,
  supportAdmin: supportAdminRouter,
  reviewsAdmin: reviewsAdminRouter,
  adminMenu: adminMenuRouter,
  eventsAdmin: eventsAdminRouter,
  admin: adminRouter,
});

export type AppRouter = typeof appRouter;
export const createCaller = createCallerFactory(appRouter);
