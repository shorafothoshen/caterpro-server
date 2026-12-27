import { Router } from "express";
import { getDb } from "../../config/db.js";
import { asyncHandler } from "../../middlewares/errorHandler.js";
import type { PackageDoc, ReviewDoc } from "../../types/databaseCollectionsTypes.js";
import { sendResponse, serializeList } from "../../utils/respond.js";
import { parsePositiveInt } from "../../utils/validate.js";

const router = Router();

// GET /api/home/stats - public platform numbers from aggregation.
router.get(
  "/stats",
  asyncHandler(async (_req, res) => {
    const db = await getDb();
    const [packageStats, totalBookings, totalCustomers, totalManagers, totalCategories] =
      await Promise.all([
        db
          .collection("packages")
          .aggregate([
            { $match: { isVisible: true, isAvailable: true } },
            {
              $group: {
                _id: null,
                totalPackages: { $sum: 1 },
                averageRating: { $avg: "$rating" },
              },
            },
          ])
          .toArray(),
        db.collection("bookings").countDocuments({ status: "completed" }),
        db.collection("user").countDocuments({ role: "customer" }),
        db.collection("user").countDocuments({ role: "manager" }),
        db.collection("categories").countDocuments(),
      ]);

    sendResponse(res, 200, "Home statistics fetched successfully", {
      totalPackages: Number(packageStats[0]?.totalPackages || 0),
      averageRating: Math.round(Number(packageStats[0]?.averageRating || 0) * 10) / 10,
      completedEvents: totalBookings,
      totalCustomers,
      totalManagers,
      totalCategories,
    });
  })
);

// GET /api/home/featured-packages?limit=3
router.get(
  "/featured-packages",
  asyncHandler(async (req, res) => {
    const limit = parsePositiveInt(req.query.limit, 3, 12);
    const db = await getDb();
    const featured = await db
      .collection<PackageDoc>("packages")
      .find({ isVisible: true, isAvailable: true, isFeatured: true })
      .sort({ rating: -1 })
      .limit(limit)
      .toArray();
    const packages =
      featured.length > 0
        ? featured
        : await db
            .collection<PackageDoc>("packages")
            .find({ isVisible: true, isAvailable: true })
            .sort({ rating: -1 })
            .limit(limit)
            .toArray();
    sendResponse(res, 200, "Featured packages fetched successfully", serializeList(packages));
  })
);

// GET /api/home/testimonials?limit=6 - top rated customer reviews.
router.get(
  "/testimonials",
  asyncHandler(async (req, res) => {
    const limit = parsePositiveInt(req.query.limit, 6, 24);
    const db = await getDb();
    const reviews = await db
      .collection<ReviewDoc>("reviews")
      .find({})
      .sort({ rating: -1, createdAt: -1 })
      .limit(limit)
      .toArray();
    sendResponse(res, 200, "Testimonials fetched successfully", serializeList(reviews));
  })
);

export default router;
