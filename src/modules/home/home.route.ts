import { Router } from "express";
import { getCollections } from "../../config/db.js";
import { asyncHandler } from "../../middlewares/errorHandler.js";
import type { PackageDoc, ReviewDoc } from "../../types/databaseCollectionsTypes.js";
import { sendResponse, serializeList } from "../../utils/respond.js";
import { parsePositiveInt } from "../../utils/validate.js";

// home related apis
const router = Router();

// GET /api/home/stats - public platform numbers from aggregation.
router.get(
  "/stats",
  asyncHandler(async (_req, res) => {
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const [packageStats, reviewStats, totalBookings, totalCustomers, totalManagers, totalCategories] =
      await Promise.all([
        packages
          .aggregate([
            { $match: { isVisible: true, isAvailable: true } },
            {
              $group: {
                _id: null,
                totalPackages: { $sum: 1 },
              },
            },
          ])
          .toArray(),
        // Average only real customer reviews - unrated packages must not
        // drag the platform rating down as 0.0.
        reviews
          .aggregate([
            {
              $group: {
                _id: null,
                averageRating: { $avg: "$rating" },
              },
            },
          ])
          .toArray(),
        bookings.countDocuments({ status: "completed" }),
        users.countDocuments({ role: "customer" }),
        users.countDocuments({ role: "manager" }),
        categories.countDocuments(),
      ]);

    sendResponse(res, 200, "Home statistics fetched successfully", {
      totalPackages: Number(packageStats[0]?.totalPackages || 0),
      averageRating: Math.round(Number(reviewStats[0]?.averageRating || 0) * 10) / 10,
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
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const featured = await packages
      .find({ isVisible: true, isAvailable: true, isFeatured: true })
      .sort({ rating: -1 })
      .limit(limit)
      .toArray();
    const result =
      featured.length > 0
        ? featured
        : await packages
            .find({ isVisible: true, isAvailable: true })
            .sort({ rating: -1 })
            .limit(limit)
            .toArray();
    sendResponse(res, 200, "Featured packages fetched successfully", serializeList(result));
  })
);

// GET /api/home/testimonials?limit=6 - top rated customer reviews.
router.get(
  "/testimonials",
  asyncHandler(async (req, res) => {
    const limit = parsePositiveInt(req.query.limit, 6, 24);
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const result = await reviews
      .find({})
      .sort({ rating: -1, createdAt: -1 })
      .limit(limit)
      .toArray();
    sendResponse(res, 200, "Testimonials fetched successfully", serializeList(result));
  })
);

export default router;
