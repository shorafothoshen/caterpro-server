import { Router } from "express";
import { ObjectId } from "mongodb";
import { getCollections } from "../../config/db.js";
import { asyncHandler, HttpError } from "../../middlewares/errorHandler.js";
import { verifyAdmin, verifyCustomer, verifyManager } from "../../middlewares/verifyRole.js";
import { getUserId, getUserRole, verifyToken } from "../../middlewares/verifyToken.js";
import type {
  BookingDoc,
  BookingStatus,
  PackageDoc,
  UserDoc,
} from "../../types/databaseCollectionsTypes.js";
import { idFilter, sendResponse, serialize, serializeList } from "../../utils/respond.js";
import {
  canTransitionBooking,
  cleanString,
  computeBookingTotal,
  paginationMeta,
  parsePagination,
  validateBookingPayload,
} from "../../utils/validate.js";

// bookings related apis
const router = Router();

async function listBookings(
  res: Parameters<Parameters<typeof asyncHandler>[0]>[1],
  filter: Record<string, unknown>,
  query: Record<string, unknown>,
  message: string
) {
  const { page, limit, skip } = parsePagination(query);
  const status = cleanString(query.status);
  const finalFilter = status ? { ...filter, status } : filter;
  const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
  const collection = bookings;
  const [result, total] = await Promise.all([
    collection.find(finalFilter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    collection.countDocuments(finalFilter),
  ]);
  sendResponse(res, 200, message, serializeList(result), paginationMeta(page, limit, total));
}

// POST /api/bookings - customer only. The total is always calculated on
// the backend from the package price in the database. Any amount sent
// by the client is ignored.
router.post(
  "/",
  verifyToken,
  verifyCustomer,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const errors = validateBookingPayload(body);
    if (errors.length) throw new HttpError(400, errors.join(", "));

    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const pkg = await packages
      .findOne(idFilter(cleanString(body.packageId)));
    if (!pkg || !pkg.isVisible || !pkg.isAvailable) {
      throw new HttpError(404, "Package not found or not available for booking.");
    }
    const guestCount = Number(body.guestCount);
    const minGuests = Math.max(20, pkg.minGuests);
    if (guestCount < minGuests) {
      throw new HttpError(
        400,
        `This package needs at least ${minGuests} guests. You selected ${guestCount}.`
      );
    }

    const customerId = getUserId(req);
    const activeBooking = await bookings.findOne({
      customerId,
      packageId: String(pkg._id),
      status: { $in: ["pending", "confirmed", "preparation", "in-progress"] },
    });
    if (activeBooking) {
      throw new HttpError(
        409,
        "You already have an active booking for this package. Please wait until it is completed or cancelled before ordering it again."
      );
    }
    const customer = await users
      .findOne(idFilter(customerId))
      .catch(() => null);
    const now = new Date();
    const doc: BookingDoc = {
      _id: new ObjectId(),
      customerId,
      customerName: customer?.name || req.user?.name || "",
      customerEmail: customer?.email || req.user?.email || "",
      customerPhone: cleanString(body.customerPhone) || customer?.phone || "",
      managerId: pkg.managerId,
      managerName: pkg.managerName,
      businessName: pkg.businessName,
      packageId: String(pkg._id),
      packageName: pkg.name,
      packageImage: pkg.image,
      category: pkg.category,
      eventType: cleanString(body.eventType) || pkg.category,
      eventDate: cleanString(body.eventDate).slice(0, 10),
      location: cleanString(body.location),
      guestCount,
      specialInstructions: cleanString(body.specialInstructions),
      pricePerPerson: pkg.pricePerPerson,
      totalAmount: computeBookingTotal(pkg.pricePerPerson, guestCount),
      status: "pending",
      paymentStatus: "unpaid",
      packageSnapshot: {
        name: pkg.name,
        category: pkg.category,
        image: pkg.image,
        pricePerPerson: pkg.pricePerPerson,
        minGuests: pkg.minGuests,
        menuItems: pkg.menuItems,
      },
      statusHistory: [{ status: "pending", at: now, by: customerId }],
      createdAt: now,
      updatedAt: now,
    };
    await bookings.insertOne(doc);
    await packages
      .updateOne(idFilter(String(pkg._id)), { $inc: { totalBookings: 1 } });
    sendResponse(res, 201, "Booking request sent successfully", serialize(doc));
  })
);

// GET /api/bookings/my - customer
router.get(
  "/my",
  verifyToken,
  verifyCustomer,
  asyncHandler(async (req, res) => {
    await listBookings(
      res,
      { customerId: getUserId(req) },
      req.query as Record<string, unknown>,
      "Your bookings fetched successfully"
    );
  })
);

// GET /api/bookings/manager/my - manager
router.get(
  "/manager/my",
  verifyToken,
  verifyManager,
  asyncHandler(async (req, res) => {
    await listBookings(
      res,
      { managerId: getUserId(req) },
      req.query as Record<string, unknown>,
      "Manager bookings fetched successfully"
    );
  })
);

// GET /api/bookings/admin/all - admin
router.get(
  "/admin/all",
  verifyToken,
  verifyAdmin,
  asyncHandler(async (req, res) => {
    await listBookings(
      res,
      {},
      req.query as Record<string, unknown>,
      "All bookings fetched successfully"
    );
  })
);

async function loadBookingForUser(req: Parameters<Parameters<typeof asyncHandler>[0]>[0]) {
  const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
  const booking = await bookings.findOne(idFilter(String(req.params.id)));
  if (!booking) throw new HttpError(404, "Booking not found");
  const role = getUserRole(req);
  const userId = getUserId(req);
  const allowed =
    role === "admin" ||
    (role === "customer" && booking.customerId === userId) ||
    (role === "manager" && booking.managerId === userId);
  if (!allowed) {
    throw new HttpError(403, "Forbidden. This booking does not belong to your account.");
  }
  return { bookings, booking };
}

// GET /api/bookings/:id - owner customer, owning manager, or admin
router.get(
  "/:id",
  verifyToken,
  asyncHandler(async (req, res) => {
    const { booking } = await loadBookingForUser(req);
    sendResponse(res, 200, "Booking fetched successfully", serialize(booking));
  })
);

// PATCH /api/bookings/:id/status - owning manager only, strict flow:
// pending, confirmed, preparation, in-progress, completed.
// Reject is allowed only from pending. No skipping steps.
router.patch(
  "/:id/status",
  verifyToken,
  verifyManager,
  asyncHandler(async (req, res) => {
    const nextStatus = cleanString((req.body ?? {}).status) as BookingStatus;
    const valid: BookingStatus[] = [
      "confirmed",
      "preparation",
      "in-progress",
      "completed",
      "rejected",
    ];
    if (!valid.includes(nextStatus)) {
      throw new HttpError(400, `status must be one of ${valid.join(", ")}`);
    }
    const { bookings, booking } = await loadBookingForUser(req);
    if (!canTransitionBooking(booking.status, nextStatus)) {
      throw new HttpError(
        409,
        `Booking cannot move from ${booking.status} to ${nextStatus}. Follow the order: pending, confirmed, preparation, in-progress, completed.`
      );
    }
    const now = new Date();
    const result = await bookings.findOneAndUpdate(
      { ...idFilter(String(req.params.id)), status: booking.status },
      {
        $set: { status: nextStatus, updatedAt: now },
        $push: { statusHistory: { status: nextStatus, at: now, by: getUserId(req) } },
      },
      { returnDocument: "after" }
    );
    if (!result) throw new HttpError(409, "Booking status changed in the meantime. Please refresh.");
    sendResponse(res, 200, `Booking status updated to ${nextStatus}`, serialize(result));
  })
);

// PATCH /api/bookings/:id/cancel - customer, pending bookings only
router.patch(
  "/:id/cancel",
  verifyToken,
  verifyCustomer,
  asyncHandler(async (req, res) => {
    const { bookings, booking } = await loadBookingForUser(req);
    if (booking.status !== "pending") {
      throw new HttpError(
        409,
        "Only a pending booking request can be cancelled. Please contact the catering manager."
      );
    }
    const now = new Date();
    const result = await bookings.findOneAndUpdate(
      { ...idFilter(String(req.params.id)), status: "pending" as BookingStatus },
      {
        $set: { status: "cancelled" as BookingStatus, updatedAt: now },
        $push: {
          statusHistory: { status: "cancelled" as BookingStatus, at: now, by: getUserId(req) },
        },
      },
      { returnDocument: "after" }
    );
    if (!result) throw new HttpError(409, "Only a pending booking request can be cancelled. Please refresh.");
    sendResponse(res, 200, "Booking cancelled successfully", serialize(result));
  })
);

export default router;
