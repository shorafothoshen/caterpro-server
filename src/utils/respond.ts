import type { Response } from "express";
import { ObjectId } from "mongodb";

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/** Consistent success envelope. The client reads json.data and json.message. */
export function sendResponse<T>(
  res: Response,
  statusCode: number,
  message: string,
  data: T,
  meta?: PaginationMeta
) {
  const body: Record<string, unknown> = { success: true, message, data };
  if (meta) body.meta = meta;
  return res.status(statusCode).json(body);
}

/** Adds a string id next to _id so the client can use either. */
export function serialize<T extends object>(doc: T | null): Record<string, unknown> | null {
  if (!doc) return null;
  const record = doc as Record<string, unknown>;
  const id = record._id instanceof ObjectId ? record._id.toHexString() : String(record._id ?? "");
  return { ...record, _id: id, id };
}

export function serializeList<T extends object>(docs: T[]): Record<string, unknown>[] {
  return docs.map((doc) => serialize(doc) as Record<string, unknown>);
}

/** Ids can be ObjectId hex strings (bookings, payments) or slugs (seeded packages). */
export function idFilter(id: string): Record<string, unknown> {
  if (/^[a-f\d]{24}$/i.test(id)) {
    return { $or: [{ _id: new ObjectId(id) }, { _id: id }] };
  }
  return { _id: id };
}
