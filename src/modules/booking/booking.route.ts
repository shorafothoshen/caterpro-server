import { Router } from "express";
import { ObjectId } from "mongodb";
import { getDb } from "../../config/db.js";
import { asyncHandler, HttpError } from "../../middlewares/errorHandler.js";
import { verifyRole } from "../../middlewares/verifyRole.js";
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
  const db = await getDb();
  const collection = db.collection<BookingDoc>("bookings");
  const [bookings, total] = await Promise.all([
    collection.find(finalFilter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    collection.countDocuments(finalFilter),
  ]);
  sendResponse(res, 200, message, serializeList(bookings), paginationMeta(page, limit, total));
}

// POST /api/bookings - customer only. The total is always calculated on
// the backend from the package price in the database. Any amount sent
// by the client is ignored.
router.post(
  "/",
  verifyToken,
  verifyRole("customer"),
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const errors = validateBookingPayload(body);
    if (errors.length) throw new HttpError(400, errors.join(", "));

    const db = await getDb();
    const pkg = await db
      .collection<PackageDoc>("packages")
      .findOne(idFilter(cleanString(body.packageId)));
    if (!pkg || !pkg.isVisible || !pkg.isAvailable) {
      throw new HttpError(404, "Package not found or not available for booking.");
    }
    const guestCount = Number(body.guestCount);
    if (guestCount < pkg.minGuests) {
      throw new HttpError(
        400,
        `This package needs at least ${pkg.minGuests} guests. You selected ${guestCount}.`
      );
    }

    const customerId = getUserId(req);
    const customer = await db
      .collection<UserDoc>("user")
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
    await db.collection<BookingDoc>("bookings").insertOne(doc);
    await db
      .collection<PackageDoc>("packages")
      .updateOne(idFilter(String(pkg._id)), { $inc: { totalBookings: 1 } });
    sendResponse(res, 201, "Booking request sent successfully", serialize(doc));
  })
);

// GET /api/bookings/my - customer
router.get(
  "/my",
  verifyToken,
  verifyRole("customer"),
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
  verifyRole("manager"),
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
  verifyRole("admin"),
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
  const db = await getDb();
  const booking = await db.collection<BookingDoc>("bookings").findOne(idFilter(String(req.params.id)));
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
  return { db, booking };
}

// GET /api/bookings/:id - owner customer, owning manager, or admin
router.get(
  "/:id",
  verifyToken,
  verifyRole("customer", "manager", "admin"),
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
  verifyRole("manager"),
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
    const { db, booking } = await loadBookingForUser(req);
    if (!canTransitionBooking(booking.status, nextStatus)) {
      throw new HttpError(
        409,
        `Booking cannot move from ${booking.status} to ${nextStatus}. Follow the order: pending, confirmed, preparation, in-progress, completed.`
      );
    }
    const now = new Date();
    const result = await db.collection<BookingDoc>("bookings").findOneAndUpdate(
      idFilter(String(req.params.id)),
      {
        $set: { status: nextStatus, updatedAt: now },
        $push: { statusHistory: { status: nextStatus, at: now, by: getUserId(req) } },
      },
      { returnDocument: "after" }
    );
    sendResponse(res, 200, `Booking status updated to ${nextStatus}`, serialize(result));
  })
);

// PATCH /api/bookings/:id/cancel - customer, pending bookings only
router.patch(
  "/:id/cancel",
  verifyToken,
  verifyRole("customer"),
  asyncHandler(async (req, res) => {
    const { db, booking } = await loadBookingForUser(req);
    if (booking.status !== "pending") {
      throw new HttpError(
        409,
        "Only a pending booking request can be cancelled. Please contact the catering manager."
      );
    }
    const now = new Date();
    const result = await db.collection<BookingDoc>("bookings").findOneAndUpdate(
      idFilter(String(req.params.id)),
      {
        $set: { status: "cancelled" as BookingStatus, updatedAt: now },
        $push: {
          statusHistory: { status: "cancelled" as BookingStatus, at: now, by: getUserId(req) },
        },
      },
      { returnDocument: "after" }
    );
    sendResponse(res, 200, "Booking cancelled successfully", serialize(result));
  })
);

export default router;
