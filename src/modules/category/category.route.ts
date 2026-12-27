import { Router } from "express";
import { getCollections } from "../../config/db.js";
import { asyncHandler, HttpError } from "../../middlewares/errorHandler.js";
import { verifyAdmin } from "../../middlewares/verifyRole.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import type { CategoryDoc } from "../../types/databaseCollectionsTypes.js";
import { idFilter, sendResponse, serialize, serializeList } from "../../utils/respond.js";
import { cleanString, isNonEmptyString } from "../../utils/validate.js";

// categories related apis
const router = Router();

const slugify = (name: string) =>
  name.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// GET /api/categories - public, packageCount comes from an aggregation
// pipeline that joins the packages collection.
router.get(
  "/",
  asyncHandler(async (_req, res) => {
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const result = await categories
      .aggregate([
        {
          $lookup: {
            from: "packages",
            let: { categoryName: "$name" },
            pipeline: [
              {
                $match: {
                  $expr: { $eq: ["$category", "$$categoryName"] },
                  isVisible: true,
                  isAvailable: true,
                },
              },
            ],
            as: "packages",
          },
        },
        { $addFields: { packageCount: { $size: "$packages" } } },
        { $project: { packages: 0 } },
        { $sort: { name: 1 } },
      ])
      .toArray();
    sendResponse(res, 200, "Categories fetched successfully", serializeList(result));
  })
);

// POST /api/categories - admin only
router.post(
  "/",
  verifyToken,
  verifyAdmin,
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    if (!isNonEmptyString(body.name)) throw new HttpError(400, "name is required");
    const name = cleanString(body.name);
    const slug = cleanString(body.slug) || slugify(name);
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const existing = await categories.findOne({
      $or: [{ _id: slug }, { slug }, { name }],
    });
    if (existing) throw new HttpError(409, "A category with this name already exists.");
    const now = new Date();
    const doc: CategoryDoc = {
      _id: slug,
      name,
      slug,
      description: cleanString(body.description),
      image: cleanString(body.image),
      createdAt: now,
      updatedAt: now,
    };
    await categories.insertOne(doc);
    sendResponse(res, 201, "Category created successfully", serialize({ ...doc, packageCount: 0 }));
  })
);

// PATCH /api/categories/:id - admin only
router.patch(
  "/:id",
  verifyToken,
  verifyAdmin,
  asyncHandler(async (req, res) => {
    const body = req.body ?? {};
    const update: Record<string, unknown> = { updatedAt: new Date() };
    for (const field of ["name", "description", "image"] as const) {
      if (body[field] !== undefined) {
        if (!isNonEmptyString(body[field]) && field === "name") {
          throw new HttpError(400, "name must be a non-empty string");
        }
        update[field] = cleanString(body[field]);
      }
    }
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const result = await categories
      .findOneAndUpdate(idFilter(String(req.params.id)), { $set: update }, { returnDocument: "after" });
    if (!result) throw new HttpError(404, "Category not found");
    sendResponse(res, 200, "Category updated successfully", serialize(result));
  })
);

// DELETE /api/categories/:id - admin only
router.delete(
  "/:id",
  verifyToken,
  verifyAdmin,
  asyncHandler(async (req, res) => {
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const category = await categories.findOne(idFilter(String(req.params.id)));
    if (!category) throw new HttpError(404, "Category not found");
    const packageCount = await packages
      .countDocuments({ category: category.name });
    if (packageCount > 0) {
      throw new HttpError(
        409,
        `Cannot delete this category. ${packageCount} package(s) still use it.`
      );
    }
    await categories.deleteOne(idFilter(String(req.params.id)));
    sendResponse(res, 200, "Category deleted successfully", { id: String(category._id) });
  })
);

export default router;
