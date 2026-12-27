import { Router } from "express";
import { ObjectId } from "mongodb";
import { getCollections } from "../../config/db.js";
import { asyncHandler, HttpError } from "../../middlewares/errorHandler.js";
import { verifyCustomer } from "../../middlewares/verifyRole.js";
import { getUserId, verifyToken } from "../../middlewares/verifyToken.js";
import type { BookingDoc, PackageDoc, ReviewDoc } from "../../types/databaseCollectionsTypes.js";
import { idFilter, sendResponse, serialize, serializeList } from "../../utils/respond.js";
import { cleanString, paginationMeta, parsePagination } from "../../utils/validate.js";

// reviews related apis
const router = Router();

// GET /api/reviews - public, newest first. Optional ?packageId= filter.
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = {};
    const packageId = cleanString(req.query.packageId);
    if (packageId) filter.packageId = packageId;
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const collection = reviews;
    const [result, total] = await Promise.all([
      collection.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
      collection.countDocuments(filter),
    ]);
    sendResponse(res, 200, "Reviews fetched successfully", serializeList(result), paginationMeta(page, limit, total));
  })
);

// POST /api/reviews - customer, only after a completed and paid booking,
// one review per booking.
router.post(
  "/",
  verifyToken,
  verifyCustomer,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const bookingId = cleanString(body.bookingId);
    const rating = Number(body.rating);
    const comment = cleanString(body.comment);
    if (!bookingId) throw new HttpError(400, "bookingId is required");
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw new HttpError(400, "rating must be a whole number between 1 and 5");
    }
    if (!comment) throw new HttpError(400, "comment is required");

    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const booking = await bookings.findOne(idFilter(bookingId));
    if (!booking) throw new HttpError(404, "Booking not found");
    if (booking.customerId !== getUserId(req)) {
      throw new HttpError(403, "Forbidden. This booking does not belong to your account.");
    }
    if (booking.status !== "completed" || booking.paymentStatus !== "paid") {
      throw new HttpError(400, "You can review a service after the event is completed and paid.");
    }
    const existing = await reviews
      .findOne({ bookingId: String(booking._id) });
    if (existing) throw new HttpError(409, "You have already reviewed this booking.");

    const now = new Date();
    const doc: ReviewDoc = {
      _id: new ObjectId(),
      bookingId: String(booking._id),
      packageId: booking.packageId,
      customerId: booking.customerId,
      customerName: booking.customerName,
      rating,
      comment,
      createdAt: now,
      updatedAt: now,
    };
    await reviews.insertOne(doc);

    // Refresh the package rating from all of its reviews.
    const [stats] = await reviews
      .aggregate([
        { $match: { packageId: booking.packageId } },
        { $group: { _id: "$packageId", average: { $avg: "$rating" }, total: { $sum: 1 } } },
      ])
      .toArray();
    if (stats) {
      await packages.updateOne(idFilter(booking.packageId), {
        $set: {
          rating: Math.round(Number(stats.average) * 10) / 10,
          totalReviews: Number(stats.total),
          updatedAt: now,
        },
      });
    }

    sendResponse(res, 201, "Review submitted successfully", serialize(doc));
  })
);

export default router;
