import { Router } from "express";
import adminRoutes from "../modules/admin/admin.route.js";
import aiRoutes from "../modules/ai/ai.route.js";
import bookingRoutes from "../modules/booking/booking.route.js";
import categoryRoutes from "../modules/category/category.route.js";
import contactRoutes from "../modules/contact/contact.route.js";
import homeRoutes from "../modules/home/home.route.js";
import packageRoutes from "../modules/package/package.route.js";
import paymentRoutes from "../modules/payment/payment.route.js";
import reviewRoutes from "../modules/review/review.route.js";
import userRoutes from "../modules/user/user.route.js";

const router = Router();

router.get("/health", (_req, res) => {
  res.status(200).json({
    success: true,
    message: "CaterPro server is running",
    data: {
      status: "ok",
      timestamp: new Date().toISOString(),
      // Boolean only, never the value: payment verification needs
      // STRIPE_SECRET_KEY in the server .env (same account as client).
      stripeConfigured: Boolean((process.env.STRIPE_SECRET_KEY ?? "").trim()),
    },
  });
});

router.use("/categories", categoryRoutes);
router.use("/packages", packageRoutes);
router.use("/bookings", bookingRoutes);
router.use("/payments", paymentRoutes);
router.use("/reviews", reviewRoutes);
router.use("/users", userRoutes);
router.use("/admin", adminRoutes);
router.use("/home", homeRoutes);
router.use("/ai", aiRoutes);
router.use("/contact", contactRoutes);

export default router;
