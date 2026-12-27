import { Router } from "express";
import { getCollections } from "../../config/db.js";
import { asyncHandler, HttpError } from "../../middlewares/errorHandler.js";
import { verifyAdmin } from "../../middlewares/verifyRole.js";
import { verifyToken } from "../../middlewares/verifyToken.js";
import type { ContactMessageDoc, ContactStatus } from "../../types/databaseCollectionsTypes.js";
import { idFilter, sendResponse, serialize, serializeList } from "../../utils/respond.js";
import {
  cleanString,
  paginationMeta,
  parsePagination,
  validateContactPayload,
} from "../../utils/validate.js";

// contact related apis
const router = Router();

// POST /api/contact - public. Saves the message so the admin can read it.
// The client shows success only when this returns 201.
router.post(
  "/",
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const errors = validateContactPayload(body);
    if (errors.length) throw new HttpError(400, errors.join(", "));

    const now = new Date();
    const doc: ContactMessageDoc = {
      name: cleanString(body.name),
      email: cleanString(body.email).toLowerCase(),
      subject: cleanString(body.subject) || "Other",
      message: cleanString(body.message),
      status: "new",
      createdAt: now,
      updatedAt: now,
    };
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const result = await contactMessages.insertOne(doc);
    sendResponse(res, 201, "Message sent successfully", {
      id: result.insertedId.toHexString(),
      status: doc.status,
    });
  })
);

// GET /api/contact - admin only, newest first. Optional ?status=new|read|replied
router.get(
  "/",
  verifyToken,
  verifyAdmin,
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query as Record<string, unknown>);
    const filter: Record<string, unknown> = {};
    const status = cleanString(req.query.status);
    if (status) filter.status = status;
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const collection = contactMessages;
    const [messages, total] = await Promise.all([
      collection.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
      collection.countDocuments(filter),
    ]);
    sendResponse(
      res,
      200,
      "Contact messages fetched successfully",
      serializeList(messages),
      paginationMeta(page, limit, total)
    );
  })
);

// PATCH /api/contact/:id - admin marks a message read or replied.
router.patch(
  "/:id",
  verifyToken,
  verifyAdmin,
  asyncHandler(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const statuses: ContactStatus[] = ["new", "read", "replied"];
    if (!statuses.includes(body.status as ContactStatus)) {
      throw new HttpError(400, `status must be one of ${statuses.join(", ")}`);
    }
    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const result = await contactMessages
      .findOneAndUpdate(
        idFilter(String(req.params.id)),
        { $set: { status: body.status as ContactStatus, updatedAt: new Date() } },
        { returnDocument: "after" }
      );
    if (!result) throw new HttpError(404, "Contact message not found");
    sendResponse(res, 200, "Contact message updated successfully", serialize(result));
  })
);

export default router;
