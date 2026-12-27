import { Router } from "express";
import { ObjectId } from "mongodb";
import { getCollections } from "../../config/db.js";
import { asyncHandler, HttpError } from "../../middlewares/errorHandler.js";
import { verifyAdmin, verifyManager, verifyManagerOrAdmin } from "../../middlewares/verifyRole.js";
import { getUserId, getUserRole, verifyToken } from "../../middlewares/verifyToken.js";
import type { PackageDoc, UserDoc } from "../../types/databaseCollectionsTypes.js";
import { idFilter, sendResponse, serialize, serializeList } from "../../utils/respond.js";
import {
  cleanString,
  paginationMeta,
  parsePagination,
  validateMenuItems,
  validatePackagePayload,
} from "../../utils/validate.js";

// packages related apis
const router = Router();

// GET /api/packages - public. Backend search, filter, sort and pagination
// (Challenge 1). Only visible and available packages are listed.
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = { isVisible: true, isAvailable: true };

    const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const search = cleanString(req.query.search);
    if (search) filter.name = { $regex: escapeRegExp(search), $options: "i" };

    // One category, or several comma-separated (the public filter sends
    // every checked category, e.g. category=Wedding,Family).
    const selectedCategories = cleanString(req.query.category)
      .split(",")
      .map((name) => name.trim())
      .filter((name) => name && name.toLowerCase() !== "all");
    if (selectedCategories.length === 1) {
      filter.category = { $regex: `^${escapeRegExp(selectedCategories[0])}$`, $options: "i" };
    } else if (selectedCategories.length > 1) {
      filter.category = {
        $in: selectedCategories.map((name) => new RegExp(`^${escapeRegExp(name)}$`, "i")),
      };
    }

    const minPrice = Number(req.query.minPrice);
    const maxPrice = Number(req.query.maxPrice);
    if (Number.isFinite(minPrice) && minPrice > 0) {
      filter.pricePerPerson = { ...(filter.pricePerPerson as object), $gte: minPrice };
    }
    if (Number.isFinite(maxPrice) && maxPrice > 0) {
      filter.pricePerPerson = { ...(filter.pricePerPerson as object), $lte: maxPrice };
    }

    const guests = Number(req.query.guests ?? req.query.minGuests);
    if (Number.isFinite(guests) && guests > 0) {
      filter.minGuests = { $lte: guests };
    }

    if (cleanString(req.query.featured) === "true") filter.isFeatured = true;

    const sortMap: Record<string, Record<string, 1 | -1>> = {
      featured: { isFeatured: -1, rating: -1 },
      "price-asc": { pricePerPerson: 1 },
      "price-desc": { pricePerPerson: -1 },
      newest: { createdAt: -1 },
      oldest: { createdAt: 1 },
      rating: { rating: -1 },
    };
    const sort = sortMap[cleanString(req.query.sort)] ?? { createdAt: -1 };

    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const collection = packages;
    const [result, total] = await Promise.all([
      collection.find(filter).sort(sort).skip(skip).limit(limit).toArray(),
      collection.countDocuments(filter),
    ]);
    sendResponse(
      res,
      200,
      "Packages fetched successfully",
      serializeList(result),
      paginationMeta(page, limit, total)
    );
  })
);

// GET /api/packages/manager/my - the logged in manager's own packages,
// including hidden ones. Declared before /:id so it is not swallowed.
router.get(
  "/manager/my",
  verifyToken,
  verifyManagerOrAdmin,
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const filter =
      getUserRole(req) === "admin" ? {} : { managerId: getUserId(req) };
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const collection = packages;
    const [result, total] = await Promise.all([
      collection.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
      collection.countDocuments(filter),
    ]);
    sendResponse(
      res,
      200,
      "Your packages fetched successfully",
      serializeList(result),
      paginationMeta(page, limit, total)
    );
  })
);

// GET /api/packages/:id - public for visible packages. The owning
// manager and admin can also open a hidden package.
router.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const pkg = await packages.findOne(idFilter(String(req.params.id)));
    if (!pkg) throw new HttpError(404, "Package not found");
    if (!pkg.isVisible || !pkg.isAvailable) {
      // Public callers get a 404. Owner and admin access goes through
      // /manager/my, so hidden packages never leak here.
      throw new HttpError(404, "Package not found");
    }
    sendResponse(res, 200, "Package fetched successfully", serialize(pkg));
  })
);

// POST /api/packages - manager only. managerId always comes from the
// token, never from the request body. Menu items live inside the package.
router.post(
  "/",
  verifyToken,
  verifyManager,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const errors = validatePackagePayload(body);
    if (errors.length) throw new HttpError(400, errors.join(", "));

    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const managerId = getUserId(req);
    const manager = await users
      .findOne(idFilter(managerId))
      .catch(() => null);

    const images = Array.isArray(body.images)
      ? (body.images as string[]).filter(Boolean)
      : cleanString(body.image)
        ? [cleanString(body.image)]
        : [];
    const now = new Date();
    const doc: PackageDoc = {
      _id: new ObjectId(),
      name: cleanString(body.name),
      description: cleanString(body.description),
      category: cleanString(body.category),
      image: images[0] || "",
      images,
      pricePerPerson: Number(body.pricePerPerson),
      minGuests: Number(body.minGuests),
      menuItems: validateMenuItems(body.menuItems).items,
      managerId,
      managerName: cleanString(body.managerName) || manager?.name || req.user?.name || "",
      businessName: cleanString(body.businessName) || manager?.businessName || "",
      location: cleanString(body.location) || manager?.address || "",
      rating: 0,
      totalReviews: 0,
      totalBookings: 0,
      isFeatured: false,
      isAvailable: body.isAvailable !== false,
      isVisible: body.isVisible !== false,
      additionalInfo: cleanString(body.additionalInfo),
      createdAt: now,
      updatedAt: now,
    };
    await packages.insertOne(doc);
    sendResponse(res, 201, "Package created successfully", serialize(doc));
  })
);

async function loadOwnedPackage(req: Parameters<Parameters<typeof asyncHandler>[0]>[0]) {
  const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
  const pkg = await packages.findOne(idFilter(String(req.params.id)));
  if (!pkg) throw new HttpError(404, "Package not found");
  const isOwner = pkg.managerId === getUserId(req);
  if (!isOwner && getUserRole(req) !== "admin") {
    throw new HttpError(403, "Forbidden. You can only manage your own packages.");
  }
  return { packages, pkg };
}

// PATCH /api/packages/:id - owning manager or admin. managerId, rating
// and counters cannot be changed through the payload.
router.patch(
  "/:id",
  verifyToken,
  verifyManagerOrAdmin,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const errors = validatePackagePayload(body, true);
    if (errors.length) throw new HttpError(400, errors.join(", "));
    const { packages, pkg } = await loadOwnedPackage(req);

    const update: Record<string, unknown> = { updatedAt: new Date() };
    for (const field of [
      "name",
      "description",
      "category",
      "location",
      "additionalInfo",
      "managerName",
      "businessName",
    ] as const) {
      if (body[field] !== undefined) update[field] = cleanString(body[field]);
    }
    if (body.pricePerPerson !== undefined) update.pricePerPerson = Number(body.pricePerPerson);
    if (body.minGuests !== undefined) update.minGuests = Number(body.minGuests);
    if (body.menuItems !== undefined) update.menuItems = validateMenuItems(body.menuItems).items;
    if (Array.isArray(body.images)) {
      update.images = (body.images as string[]).filter(Boolean);
      update.image = (update.images as string[])[0] || pkg.image;
    } else if (body.image !== undefined) {
      update.image = cleanString(body.image);
    }
    if (typeof body.isAvailable === "boolean") update.isAvailable = body.isAvailable;
    if (typeof body.isVisible === "boolean") update.isVisible = body.isVisible;
    if (getUserRole(req) === "admin" && typeof body.isFeatured === "boolean") {
      update.isFeatured = body.isFeatured;
    }

    const result = await packages
      .findOneAndUpdate(idFilter(String(req.params.id)), { $set: update }, { returnDocument: "after" });
    sendResponse(res, 200, "Package updated successfully", serialize(result));
  })
);

// PATCH /api/packages/:id/visibility - admin toggles visible / featured.
router.patch(
  "/:id/visibility",
  verifyToken,
  verifyAdmin,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const update: Record<string, unknown> = { updatedAt: new Date() };
    if (typeof body.isVisible === "boolean") update.isVisible = body.isVisible;
    if (typeof body.isFeatured === "boolean") update.isFeatured = body.isFeatured;
    if (typeof body.isAvailable === "boolean") update.isAvailable = body.isAvailable;
    if (Object.keys(update).length === 1) {
      throw new HttpError(400, "Send isVisible, isFeatured or isAvailable as a boolean.");
    }
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const result = await packages
      .findOneAndUpdate(idFilter(String(req.params.id)), { $set: update }, { returnDocument: "after" });
    if (!result) throw new HttpError(404, "Package not found");
    sendResponse(res, 200, "Package visibility updated successfully", serialize(result));
  })
);

// DELETE /api/packages/:id - owning manager or admin.
router.delete(
  "/:id",
  verifyToken,
  verifyManagerOrAdmin,
  asyncHandler(async (req, res) => {
    const { packages, pkg } = await loadOwnedPackage(req);
    await packages.deleteOne(idFilter(String(req.params.id)));
    sendResponse(res, 200, "Package deleted successfully", { id: String(pkg._id) });
  })
);

export default router;
