import { adminRouter } from "./routers/admin";
import { accountRouter, alertsRouter, assistantRouter, authRouter, cartRouter, catalogRouter, checkoutRouter, pincodeRouter, supportRouter, trackRouter } from "./routers/store";
import { supportAdminRouter } from "./routers/admin-support";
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
  supportAdmin: supportAdminRouter,
  admin: adminRouter,
});

export type AppRouter = typeof appRouter;
export const createCaller = createCallerFactory(appRouter);
