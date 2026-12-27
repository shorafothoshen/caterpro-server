import { Router } from "express";
import Stripe from "stripe";
import { ObjectId } from "mongodb";
import { getCollections } from "../../config/db.js";
import { asyncHandler, HttpError } from "../../middlewares/errorHandler.js";
import { verifyAdmin, verifyCustomer, verifyCustomerOrAdmin, verifyManager } from "../../middlewares/verifyRole.js";
import { getUserId, getUserRole, verifyToken } from "../../middlewares/verifyToken.js";
import type { BookingDoc, PaymentDoc } from "../../types/databaseCollectionsTypes.js";
import { idFilter, sendResponse, serialize, serializeList } from "../../utils/respond.js";
import {
  checkPaymentSave,
  checkStripeSession,
  cleanString,
  paginationMeta,
  parsePagination,
} from "../../utils/validate.js";

// payments related apis
const router = Router();

// POST /api/payments - customer only.
// Stripe checkout runs in the client app. After Stripe confirms the
// payment, the client posts the transaction here and this endpoint
// re-verifies everything before saving history: the booking belongs to
// the customer, the event is Completed, the amount equals the booking
// total from the database, currency is BDT, and there is no earlier
// successful payment for the booking. A duplicate returns 409, which
// the client treats as alreadyPaid. Since v3 the server also retrieves
// the Checkout Session from Stripe itself (STRIPE_SECRET_KEY, same
// Stripe account as the client) and requires payment_status paid,
// currency bdt, amount_total equal to the booking total in poisha, and
// a matching metadata bookingId. Without the key it fails closed with
// 503 - a made-up session id can never mark a booking paid.
router.post(
  "/",
  verifyToken,
  verifyCustomer,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const bookingId = cleanString(body.bookingId);
    if (!bookingId) throw new HttpError(400, "bookingId is required");

    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const booking = await bookings.findOne(idFilter(bookingId));
    if (!booking) throw new HttpError(404, "Booking not found");

    const existingPaid = await payments
      .findOne({ bookingId: String(booking._id), status: "paid" });

    const check = checkPaymentSave({
      bookingStatus: booking.status,
      bookingPaymentStatus: booking.paymentStatus,
      bookingCustomerId: booking.customerId,
      bookingTotalAmount: booking.totalAmount,
      requestCustomerId: getUserId(req),
      amount: body.amount,
      currency: body.currency,
      stripeSessionId: body.stripeSessionId,
      existingPaidPayment: Boolean(existingPaid),
    });
    if (!check.ok) throw new HttpError(check.statusCode, check.message);

    // Verify with Stripe directly. Fail closed: no key, no save.
    const stripeSecretKey = (process.env.STRIPE_SECRET_KEY ?? "").trim();
    if (!stripeSecretKey) {
      throw new HttpError(
        503,
        "Payment verification is not configured on the server (STRIPE_SECRET_KEY is missing). The payment was not saved."
      );
    }
    const stripeSessionId = cleanString(body.stripeSessionId);
    const stripe = new Stripe(stripeSecretKey);
    let stripeSession: unknown;
    try {
      stripeSession = await stripe.checkout.sessions.retrieve(stripeSessionId);
    } catch {
      throw new HttpError(400, "This Stripe session was not found. The payment was not saved.");
    }
    const stripeCheck = checkStripeSession({
      session: stripeSession,
      bookingId: String(booking._id),
      bookingTotalAmount: booking.totalAmount,
    });
    if (!stripeCheck.ok) throw new HttpError(stripeCheck.statusCode, stripeCheck.message);

    const now = new Date();
    const doc: PaymentDoc = {
      _id: new ObjectId(),
      bookingId: String(booking._id),
      customerId: booking.customerId,
      customerName: booking.customerName,
      managerId: booking.managerId,
      managerName: booking.managerName,
      businessName: booking.businessName,
      amount: booking.totalAmount,
      currency: "BDT",
      method: "Stripe",
      stripeSessionId,
      tranId: stripeSessionId,
      status: "paid",
      paidAt: now,
      createdAt: now,
      updatedAt: now,
    };

    try {
      await payments.insertOne(doc);
    } catch (error) {
      // Unique index on stripeSessionId or paid booking: a repeated
      // verify call lands here and is reported as already paid.
      const code = (error as { code?: number })?.code;
      if (code === 11000) throw new HttpError(409, "This booking is already paid.");
      throw error;
    }

    await bookings
      .updateOne(idFilter(bookingId), { $set: { paymentStatus: "paid", updatedAt: now } });

    sendResponse(res, 201, "Payment saved successfully", serialize(doc));
  })
);

async function listPayments(
  res: Parameters<Parameters<typeof asyncHandler>[0]>[1],
  filter: Record<string, unknown>,
  query: Record<string, unknown>,
  message: string
) {
  const { page, limit, skip } = parsePagination(query);
  const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
  const collection = payments;
  const [result, total] = await Promise.all([
    collection.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    collection.countDocuments(filter),
  ]);
  sendResponse(res, 200, message, serializeList(result), paginationMeta(page, limit, total));
}

// GET /api/payments/history/:userId - the customer themself, or admin
router.get(
  "/history/:userId",
  verifyToken,
  verifyCustomerOrAdmin,
  asyncHandler(async (req, res) => {
    if (getUserRole(req) !== "admin" && String(req.params.userId) !== getUserId(req)) {
      throw new HttpError(403, "Forbidden. You can only see your own payment history.");
    }
    await listPayments(
      res,
      { customerId: String(req.params.userId) },
      req.query as Record<string, unknown>,
      "Payment history fetched successfully"
    );
  })
);

// GET /api/payments/manager/my - manager revenue list
router.get(
  "/manager/my",
  verifyToken,
  verifyManager,
  asyncHandler(async (req, res) => {
    await listPayments(
      res,
      { managerId: getUserId(req) },
      req.query as Record<string, unknown>,
      "Manager payments fetched successfully"
    );
  })
);

// GET /api/payments - admin, all transactions
router.get(
  "/",
  verifyToken,
  verifyAdmin,
  asyncHandler(async (req, res) => {
    await listPayments(
      res,
      {},
      req.query as Record<string, unknown>,
      "All transactions fetched successfully"
    );
  })
);

// GET /api/payments/:id - owner customer, owning manager, or admin
router.get(
  "/:id",
  verifyToken,
  asyncHandler(async (req, res) => {
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const payment = await payments.findOne(idFilter(String(req.params.id)));
    if (!payment) throw new HttpError(404, "Payment not found");
    const role = getUserRole(req);
    const userId = getUserId(req);
    const allowed =
      role === "admin" ||
      (role === "customer" && payment.customerId === userId) ||
      (role === "manager" && payment.managerId === userId);
    if (!allowed) throw new HttpError(403, "Forbidden. This payment is not yours.");
    sendResponse(res, 200, "Payment fetched successfully", serialize(payment));
  })
);

export default router;
