import { ObjectId } from "mongodb";
import type { BookingStatus, MenuItem } from "../types/databaseCollectionsTypes.js";

// Manual validation helpers, same style as the MentorLagbe server.
// No schema library. Validators return a list of error strings.

export const isValidObjectId = (value: unknown): value is string =>
  typeof value === "string" && ObjectId.isValid(value);

export const cleanString = (value: unknown): string =>
  typeof value === "string" ? value.trim() : "";

export const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

export const isValidEmail = (value: unknown): boolean =>
  typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export const isPositiveNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

export const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

export const isValidDateString = (value: unknown): value is string =>
  typeof value === "string" && !Number.isNaN(Date.parse(value));

export function parsePositiveInt(value: unknown, fallback: number, max?: number): number {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return max ? Math.min(parsed, max) : parsed;
}

export function parsePagination(query: Record<string, unknown>) {
  const page = parsePositiveInt(query.page, 1);
  const limit = parsePositiveInt(query.limit, 10, 100);
  return { page, limit, skip: (page - 1) * limit };
}

export function paginationMeta(page: number, limit: number, total: number) {
  return { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

const FOOD_CATEGORIES = ["Appetizer", "Main Course", "Dessert", "Beverage"];

export function validateMenuItems(value: unknown): { items: MenuItem[]; errors: string[] } {
  const errors: string[] = [];
  if (!Array.isArray(value) || value.length === 0) {
    return { items: [], errors: ["menuItems must be a non-empty array inside the package"] };
  }
  const items: MenuItem[] = [];
  value.forEach((raw, index) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    const name = cleanString(item.name);
    const description = cleanString(item.description);
    const foodCategory = cleanString(item.foodCategory ?? item.category);
    if (!name) errors.push(`menuItems[${index}].name is required`);
    if (!description) errors.push(`menuItems[${index}].description is required`);
    if (!FOOD_CATEGORIES.includes(foodCategory)) {
      errors.push(
        `menuItems[${index}].foodCategory must be one of ${FOOD_CATEGORIES.join(", ")}`
      );
    }
    items.push({
      name,
      description,
      foodCategory,
      ...(isNonEmptyString(item.image) ? { image: cleanString(item.image) } : {}),
    });
  });
  return { items, errors };
}

export function validatePackagePayload(body: Record<string, unknown>, partial = false): string[] {
  const errors: string[] = [];
  const required = (field: string) => {
    if (!partial && !isNonEmptyString(body[field])) errors.push(`${field} is required`);
    if (partial && body[field] !== undefined && !isNonEmptyString(body[field])) {
      errors.push(`${field} must be a non-empty string`);
    }
  };
  required("name");
  required("description");
  required("category");
  if (!partial || body.pricePerPerson !== undefined) {
    if (!isPositiveNumber(body.pricePerPerson)) {
      errors.push("pricePerPerson must be a positive number");
    }
  }
  if (!partial || body.minGuests !== undefined) {
    if (!isPositiveNumber(body.minGuests) || !Number.isInteger(body.minGuests) || body.minGuests < 20) {
      errors.push("minGuests must be a whole number of at least 20");
    }
  }
  if (body.images !== undefined && !isStringArray(body.images)) {
    errors.push("images must be an array of image URLs");
  }
  if (!partial || body.menuItems !== undefined) {
    errors.push(...validateMenuItems(body.menuItems).errors);
  }
  return errors;
}

export function validateBookingPayload(body: Record<string, unknown>): string[] {
  const errors: string[] = [];
  if (!isNonEmptyString(body.packageId)) errors.push("packageId is required");
  if (!isValidDateString(body.eventDate)) {
    errors.push("eventDate must be a valid date");
  } else if (new Date(String(body.eventDate)).getTime() < startOfToday()) {
    errors.push("eventDate must be today or a future date");
  }
  if (!isNonEmptyString(body.location)) errors.push("location is required");
  if (!isPositiveNumber(body.guestCount) || !Number.isInteger(body.guestCount)) {
    errors.push("guestCount must be a positive whole number");
  }
  return errors;
}

/** Contact form payload. Subject is optional (defaults to Other). */
export function validateContactPayload(body: Record<string, unknown>): string[] {
  const errors: string[] = [];
  if (!isNonEmptyString(body.name)) errors.push("name is required");
  else if (cleanString(body.name).length > 100) errors.push("name must be 100 characters or less");
  if (!isValidEmail(body.email)) errors.push("a valid email is required");
  if (body.subject !== undefined && cleanString(body.subject).length > 120) {
    errors.push("subject must be 120 characters or less");
  }
  if (!isNonEmptyString(body.message)) errors.push("message is required");
  else if (cleanString(body.message).length < 5) errors.push("message is too short");
  else if (cleanString(body.message).length > 2000) {
    errors.push("message must be 2000 characters or less");
  }
  return errors;
}

function startOfToday(): number {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now.getTime();
}

// ---------------------------------------------------------------------------
// Pure booking and payment logic. Kept here so it can be unit tested
// without a database.
// ---------------------------------------------------------------------------

export const BOOKING_FLOW: BookingStatus[] = [
  "pending",
  "confirmed",
  "preparation",
  "in-progress",
  "completed",
];

/** Strict one-step flow. Reject is allowed only from pending. */
export function canTransitionBooking(from: BookingStatus, to: BookingStatus): boolean {
  if (to === "rejected") return from === "pending";
  const fromIndex = BOOKING_FLOW.indexOf(from);
  const toIndex = BOOKING_FLOW.indexOf(to);
  if (fromIndex === -1 || toIndex === -1) return false;
  return toIndex === fromIndex + 1;
}

export function computeBookingTotal(pricePerPerson: number, guestCount: number): number {
  return pricePerPerson * guestCount;
}

export interface PaymentCheckInput {
  bookingStatus: string;
  bookingPaymentStatus: string;
  bookingCustomerId: string;
  bookingTotalAmount: number;
  requestCustomerId: string;
  amount: unknown;
  currency: unknown;
  stripeSessionId: unknown;
  existingPaidPayment: boolean;
}

export interface PaymentCheckResult {
  ok: boolean;
  statusCode: number;
  message: string;
}

/** Every rule the backend re-checks before saving a Stripe transaction. */
export function checkPaymentSave(input: PaymentCheckInput): PaymentCheckResult {
  if (!isNonEmptyString(input.stripeSessionId)) {
    return { ok: false, statusCode: 400, message: "stripeSessionId is required" };
  }
  if (input.bookingCustomerId !== input.requestCustomerId) {
    return { ok: false, statusCode: 403, message: "This booking does not belong to your account." };
  }
  if (input.existingPaidPayment || input.bookingPaymentStatus === "paid") {
    return { ok: false, statusCode: 409, message: "This booking is already paid." };
  }
  if (input.bookingStatus !== "completed") {
    return {
      ok: false,
      statusCode: 400,
      message: "Payment is available only after the event is Completed.",
    };
  }
  if (!isPositiveNumber(input.amount) || input.amount !== input.bookingTotalAmount) {
    return {
      ok: false,
      statusCode: 400,
      message: "Payment amount does not match the booking total.",
    };
  }
  if (String(input.currency || "").toUpperCase() !== "BDT") {
    return { ok: false, statusCode: 400, message: "Payment currency must be BDT." };
  }
  return { ok: true, statusCode: 200, message: "Payment verified" };
}

export interface StripeSessionCheckInput {
  session: unknown;
  bookingId: string;
  bookingTotalAmount: number;
}

/**
 * Pure check of a Stripe Checkout Session retrieved from Stripe itself
 * (v3). The client-sent amount/currency are never trusted on their own:
 * the session must be paid, in BDT, for exactly the booking total
 * (Stripe stores amount_total in poisha, BDT x 100), and its metadata
 * bookingId must match exactly (the client checkout route sets it),
 * so a paid session can never be replayed against another booking.
 */
export function checkStripeSession(input: StripeSessionCheckInput): PaymentCheckResult {
  const session = (input.session ?? {}) as Record<string, unknown>;
  if (session.payment_status !== "paid") {
    return { ok: false, statusCode: 400, message: "Stripe has not confirmed this payment as paid." };
  }
  if (String(session.currency ?? "").toLowerCase() !== "bdt") {
    return { ok: false, statusCode: 400, message: "Stripe payment currency must be BDT." };
  }
  const expectedPoisha = Math.round(input.bookingTotalAmount * 100);
  if (typeof session.amount_total !== "number" || session.amount_total !== expectedPoisha) {
    return {
      ok: false,
      statusCode: 400,
      message: "Stripe payment amount does not match the booking total.",
    };
  }
  const metadata = (session.metadata ?? {}) as Record<string, unknown>;
  const metadataBookingId = cleanString(metadata.bookingId);
  if (metadataBookingId !== input.bookingId) {
    return {
      ok: false,
      statusCode: 400,
      message: "This Stripe session belongs to a different booking.",
    };
  }
  return { ok: true, statusCode: 200, message: "Stripe payment verified" };
}

// ---------------------------------------------------------------------------
// CaterPro Assistant query parsing (shared by rule-based and Gemini paths).
// ---------------------------------------------------------------------------

export interface AssistantQuery {
  guests: number;
  budget?: number;
  perPersonMax?: number;
  category?: string;
  topic: "payment" | "booking" | "packages";
}

export function parseAssistantQuery(message: string): AssistantQuery {
  const text = message.toLowerCase();
  if (/(pay|payment|advance|stripe)/.test(text)) {
    return { guests: 80, topic: "payment" };
  }
  if (/(book|booking|confirm|cancel)/.test(text) && !/(package|menu|guest|budget)/.test(text)) {
    return { guests: 80, topic: "booking" };
  }
  const guestsMatch =
    text.match(/(\d{2,4})\s*(guest|people|person|jon)/) ?? text.match(/for\s+(\d{2,4})/);
  const perPersonMatch = text.match(/under\s*(?:bdt\s*)?(\d{3,4})/);
  const budgetMatch = text.replace(/,/g, "").match(/(\d{4,7})\s*(bdt|taka|tk)?/);
  const guests = guestsMatch ? Number.parseInt(guestsMatch[1], 10) : 80;
  const budget =
    budgetMatch && Number.parseInt(budgetMatch[1], 10) >= 5000
      ? Number.parseInt(budgetMatch[1], 10)
      : undefined;
  const category = ["wedding", "corporate", "birthday", "outdoor", "family"].find((c) =>
    text.includes(c)
  );
  return {
    guests,
    budget,
    perPersonMax: perPersonMatch ? Number.parseInt(perPersonMatch[1], 10) : undefined,
    category,
    topic: "packages",
  };
}
