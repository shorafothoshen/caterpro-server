import { Router } from "express";
import { getDb } from "../../config/db.js";
import { asyncHandler, HttpError } from "../../middlewares/errorHandler.js";
import { verifyRole } from "../../middlewares/verifyRole.js";
import { getUserId, getUserRole, verifyToken } from "../../middlewares/verifyToken.js";
import type { UserDoc } from "../../types/databaseCollectionsTypes.js";
import { idFilter, sendResponse, serialize } from "../../utils/respond.js";
import { cleanString } from "../../utils/validate.js";

const router = Router();

// GET /api/users/me - profile of the logged in user. Falls back to the
// JWT claims if the BetterAuth user document is not found.
router.get(
  "/me",
  verifyToken,
  verifyRole("customer", "manager", "admin"),
  asyncHandler(async (req, res) => {
    const userId = getUserId(req);
    const db = await getDb();
    const user = await db.collection<UserDoc>("user").findOne(idFilter(userId)).catch(() => null);
    if (user) {
      return sendResponse(res, 200, "Profile fetched successfully", serialize(user));
    }
    return sendResponse(res, 200, "Profile fetched successfully", {
      id: userId,
      name: req.user?.name || "",
      email: req.user?.email || "",
      role: getUserRole(req),
    });
  })
);

// PATCH /api/users/me - update own profile. Role can never be changed here.
router.patch(
  "/me",
  verifyToken,
  verifyRole("customer", "manager", "admin"),
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const update: Record<string, unknown> = { updatedAt: new Date() };
    for (const field of [
      "name",
      "phone",
      "businessName",
      "businessDescription",
      "address",
      "image",
    ] as const) {
      if (body[field] !== undefined) update[field] = cleanString(body[field]);
    }
    if (Object.keys(update).length === 1) {
      throw new HttpError(400, "Nothing to update. Send name, phone or business fields.");
    }
    const db = await getDb();
    const result = await db
      .collection<UserDoc>("user")
      .findOneAndUpdate(idFilter(getUserId(req)), { $set: update }, { returnDocument: "after" });
    if (!result) throw new HttpError(404, "User profile not found");
    sendResponse(res, 200, "Profile updated successfully", serialize(result));
  })
);

export default router;
