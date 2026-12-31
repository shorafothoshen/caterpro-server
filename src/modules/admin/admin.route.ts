import { Router } from "express";
import { getCollections } from "../../config/db.js";
import { asyncHandler, HttpError } from "../../middlewares/errorHandler.js";
import { verifyAdmin } from "../../middlewares/verifyRole.js";
import { getUserId, verifyToken } from "../../middlewares/verifyToken.js";
import type {
  BookingDoc,
  PaymentDoc,
  Role,
  UserDoc,
} from "../../types/databaseCollectionsTypes.js";
import { idFilter, sendResponse, serialize, serializeList } from "../../utils/respond.js";
import { cleanString, paginationMeta, parsePagination } from "../../utils/validate.js";

// admin related apis
const router = Router();

// Every admin route needs a valid token and the admin role. The
// MentorLagbe admin stats endpoint had no auth - that gap is fixed here.
router.use(verifyToken, verifyAdmin);

// GET /api/admin/stats - dashboard analytics with MongoDB aggregation
// pipelines (Challenge 3).
router.get(
  "/stats",
  asyncHandler(async (_req, res) => {
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();

    const [
      roleCounts,
      totalPackages,
      totalBookings,
      revenueAgg,
      monthlyRevenue,
      statusDistribution,
      popularPackages,
      awaitingPayment,
      awaitingCount,
    ] = await Promise.all([
      users
        .aggregate([{ $group: { _id: "$role", count: { $sum: 1 } } }])
        .toArray(),
      packages.countDocuments(),
      bookings.countDocuments(),
      payments
        .aggregate([
          { $match: { status: "paid" } },
          { $group: { _id: null, total: { $sum: "$amount" }, count: { $sum: 1 } } },
        ])
        .toArray(),
      payments
        .aggregate([
          { $match: { status: "paid", paidAt: { $ne: null } } },
          {
            $group: {
              _id: {
                year: { $year: "$paidAt" },
                month: { $month: "$paidAt" },
              },
              revenue: { $sum: "$amount" },
              payments: { $sum: 1 },
            },
          },
          { $sort: { "_id.year": -1, "_id.month": -1 } },
          { $limit: 12 },
          { $sort: { "_id.year": 1, "_id.month": 1 } },
        ])
        .toArray(),
      bookings
        .aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }, { $sort: { count: -1 } }])
        .toArray(),
      bookings
        .aggregate([
          {
            $group: {
              _id: "$packageId",
              packageName: { $first: "$packageName" },
              totalBookings: { $sum: 1 },
              totalAmount: { $sum: "$totalAmount" },
            },
          },
          { $sort: { totalBookings: -1 } },
          { $limit: 5 },
        ])
        .toArray(),
      bookings
        .find({ status: "completed", paymentStatus: { $ne: "paid" } })
        .sort({ updatedAt: -1 })
        .limit(10)
        .toArray(),
      bookings.countDocuments({ status: "completed", paymentStatus: { $ne: "paid" } }),
    ]);

    const byRole = Object.fromEntries(
      roleCounts.map((row) => [String(row._id || "customer"), Number(row.count)])
    );

    sendResponse(res, 200, "Admin statistics fetched successfully", {
      totalUsers: Object.values(byRole).reduce((sum, n) => sum + n, 0),
      totalCustomers: byRole.customer || 0,
      totalManagers: byRole.manager || 0,
      totalAdmins: byRole.admin || 0,
      totalPackages,
      totalBookings,
      totalRevenue: Number(revenueAgg[0]?.total || 0),
      totalPaidPayments: Number(revenueAgg[0]?.count || 0),
      monthlyRevenue: monthlyRevenue.map((row) => ({
        year: row._id.year,
        month: row._id.month,
        revenue: row.revenue,
        payments: row.payments,
      })),
      bookingStatusDistribution: statusDistribution.map((row) => ({
        status: row._id,
        count: row.count,
      })),
      popularPackages: popularPackages.map((row) => ({
        packageId: row._id,
        packageName: row.packageName,
        totalBookings: row.totalBookings,
        totalAmount: row.totalAmount,
      })),
      awaitingPaymentCount: awaitingCount,
      awaitingPayment: serializeList(awaitingPayment),
    });
  })
);

// GET /api/admin/users - optional ?role=customer|manager|admin
router.get(
  "/users",
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = {};
    const role = cleanString(req.query.role);
    if (role) filter.role = role;
    const search = cleanString(req.query.search);
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$or = [
        { name: { $regex: escaped, $options: "i" } },
        { email: { $regex: escaped, $options: "i" } },
      ];
    }
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const collection = users;
    const [result, total, customerCounts, managerCounts] = await Promise.all([
      collection.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
      collection.countDocuments(filter),
      bookings.aggregate([{ $group: { _id: "$customerId", count: { $sum: 1 } } }]).toArray(),
      bookings.aggregate([{ $group: { _id: "$managerId", count: { $sum: 1 } } }]).toArray(),
    ]);
    const byCustomer = new Map(customerCounts.map((row) => [String(row._id), Number(row.count)]));
    const byManager = new Map(managerCounts.map((row) => [String(row._id), Number(row.count)]));
    const withBookings = serializeList(result).map((user) => ({
      ...user,
      location: user.address ?? "",
      totalBookings:
        user.role === "manager"
          ? byManager.get(String(user.id)) ?? 0
          : byCustomer.get(String(user.id)) ?? 0,
    }));
    sendResponse(res, 200, "Users fetched successfully", withBookings, paginationMeta(page, limit, total));
  })
);

// PATCH /api/admin/users/:id - role change and activate/deactivate.
// An admin cannot demote or deactivate themself.
router.patch(
  "/users/:id",
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const update: Record<string, unknown> = { updatedAt: new Date() };
    const roles: Role[] = ["customer", "manager", "admin"];
    if (body.role !== undefined) {
      if (!roles.includes(body.role as Role)) {
        throw new HttpError(400, `role must be one of ${roles.join(", ")}`);
      }
      update.role = body.role;
    }
    if (body.isActive !== undefined) {
      if (typeof body.isActive !== "boolean") {
        throw new HttpError(400, "isActive must be a boolean");
      }
      update.isActive = body.isActive;
    }
    if (Object.keys(update).length === 1) {
      throw new HttpError(400, "Send role or isActive to update this user.");
    }
    if (String(req.params.id) === getUserId(req)) {
      if ((update.role && update.role !== "admin") || update.isActive === false) {
        throw new HttpError(400, "You cannot demote or deactivate your own admin account.");
      }
    }
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const result = await users
      .findOneAndUpdate(idFilter(String(req.params.id)), { $set: update }, { returnDocument: "after" });
    if (!result) throw new HttpError(404, "User not found");
    sendResponse(res, 200, "User updated successfully", serialize(result));
  })
);

// GET /api/admin/bookings
router.get(
  "/bookings",
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = {};
    const status = cleanString(req.query.status);
    if (status) filter.status = status;
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const collection = bookings;
    const [result, total] = await Promise.all([
      collection.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
      collection.countDocuments(filter),
    ]);
    sendResponse(res, 200, "All bookings fetched successfully", serializeList(result), paginationMeta(page, limit, total));
  })
);

// GET /api/admin/transactions
router.get(
  "/transactions",
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const collection = payments;
    const [result, total] = await Promise.all([
      collection.find({}).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
      collection.countDocuments({}),
    ]);
    sendResponse(res, 200, "All transactions fetched successfully", serializeList(result), paginationMeta(page, limit, total));
  })
);

export default router;
