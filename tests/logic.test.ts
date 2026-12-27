import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canTransitionBooking,
  checkPaymentSave,
  checkStripeSession,
  computeBookingTotal,
  parseAssistantQuery,
  validateBookingPayload,
  validateContactPayload,
  validateMenuItems,
  validatePackagePayload,
} from "../src/utils/validate.js";

describe("booking status flow", () => {
  it("allows one step forward", () => {
    assert.equal(canTransitionBooking("pending", "confirmed"), true);
    assert.equal(canTransitionBooking("confirmed", "preparation"), true);
    assert.equal(canTransitionBooking("preparation", "in-progress"), true);
    assert.equal(canTransitionBooking("in-progress", "completed"), true);
  });

  it("blocks skipping and going backwards", () => {
    assert.equal(canTransitionBooking("pending", "completed"), false);
    assert.equal(canTransitionBooking("confirmed", "completed"), false);
    assert.equal(canTransitionBooking("completed", "confirmed"), false);
    assert.equal(canTransitionBooking("pending", "pending"), false);
  });

  it("allows reject only from pending", () => {
    assert.equal(canTransitionBooking("pending", "rejected"), true);
    assert.equal(canTransitionBooking("confirmed", "rejected"), false);
    assert.equal(canTransitionBooking("completed", "rejected"), false);
  });

  it("computes the total on the server", () => {
    assert.equal(computeBookingTotal(650, 100), 65000);
  });
});

describe("payment save checks", () => {
  const base = {
    bookingStatus: "completed",
    bookingPaymentStatus: "unpaid",
    bookingCustomerId: "customer-1",
    bookingTotalAmount: 65000,
    requestCustomerId: "customer-1",
    amount: 65000,
    currency: "BDT",
    stripeSessionId: "cs_test_123",
    existingPaidPayment: false,
  };

  it("accepts a correct completed payment", () => {
    assert.equal(checkPaymentSave(base).ok, true);
  });

  it("blocks payment before completion", () => {
    const result = checkPaymentSave({ ...base, bookingStatus: "confirmed" });
    assert.equal(result.ok, false);
    assert.equal(result.statusCode, 400);
  });

  it("blocks a wrong amount and wrong currency", () => {
    assert.equal(checkPaymentSave({ ...base, amount: 100 }).statusCode, 400);
    assert.equal(checkPaymentSave({ ...base, currency: "USD" }).statusCode, 400);
  });

  it("blocks another customer", () => {
    assert.equal(
      checkPaymentSave({ ...base, requestCustomerId: "customer-2" }).statusCode,
      403
    );
  });

  it("blocks duplicate payment with 409", () => {
    assert.equal(checkPaymentSave({ ...base, existingPaidPayment: true }).statusCode, 409);
    assert.equal(
      checkPaymentSave({ ...base, bookingPaymentStatus: "paid" }).statusCode,
      409
    );
  });
});

describe("stripe session verification", () => {
  const paidSession = {
    payment_status: "paid",
    currency: "bdt",
    amount_total: 6500000,
    metadata: { bookingId: "booking-1", customerId: "customer-1" },
  };
  const input = { bookingId: "booking-1", bookingTotalAmount: 65000 };

  it("accepts a paid session for the exact booking total in poisha", () => {
    assert.equal(checkStripeSession({ ...input, session: paidSession }).ok, true);
  });

  it("rejects an unpaid session", () => {
    const result = checkStripeSession({
      ...input,
      session: { ...paidSession, payment_status: "unpaid" },
    });
    assert.equal(result.ok, false);
    assert.equal(result.statusCode, 400);
  });

  it("rejects a wrong amount or wrong currency", () => {
    assert.equal(
      checkStripeSession({ ...input, session: { ...paidSession, amount_total: 100 } }).ok,
      false
    );
    assert.equal(
      checkStripeSession({ ...input, session: { ...paidSession, currency: "usd" } }).ok,
      false
    );
  });

  it("rejects a session for a different booking", () => {
    const result = checkStripeSession({
      ...input,
      session: { ...paidSession, metadata: { bookingId: "booking-2" } },
    });
    assert.equal(result.ok, false);
  });

  it("accepts a session without metadata bookingId when amount matches", () => {
    assert.equal(
      checkStripeSession({ ...input, session: { ...paidSession, metadata: {} } }).ok,
      true
    );
  });

  it("rejects a missing or malformed session", () => {
    assert.equal(checkStripeSession({ ...input, session: null }).ok, false);
    assert.equal(checkStripeSession({ ...input, session: {} }).ok, false);
  });
});

describe("payload validation", () => {
  it("validates embedded menu items", () => {
    const good = validateMenuItems([
      { name: "Biryani", description: "Fragrant rice", foodCategory: "Main Course" },
    ]);
    assert.deepEqual(good.errors, []);

    const bad = validateMenuItems([{ name: "", description: "", foodCategory: "Snack" }]);
    assert.equal(bad.errors.length, 3);
    assert.equal(validateMenuItems([]).errors.length, 1);
  });

  it("validates package payloads", () => {
    const errors = validatePackagePayload({
      name: "Test",
      description: "Desc",
      category: "Wedding",
      pricePerPerson: -5,
      minGuests: 0,
      menuItems: [],
    });
    assert.ok(errors.some((e) => e.includes("pricePerPerson")));
    assert.ok(errors.some((e) => e.includes("minGuests")));
    assert.ok(errors.some((e) => e.includes("menuItems")));
  });

  it("rejects past event dates", () => {
    const errors = validateBookingPayload({
      packageId: "royal-wedding-feast",
      eventDate: "2020-01-01",
      location: "Dhaka",
      guestCount: 100,
    });
    assert.ok(errors.some((e) => e.includes("future")));
  });
});

describe("assistant query parsing", () => {
  it("reads guests, budget and category", () => {
    const query = parseAssistantQuery("Birthday for 80 guests, budget 40000");
    assert.equal(query.guests, 80);
    assert.equal(query.budget, 40000);
    assert.equal(query.category, "birthday");
    assert.equal(query.topic, "packages");
  });

  it("reads per person limits", () => {
    const query = parseAssistantQuery("Under BDT 500/person wedding packages");
    assert.equal(query.perPersonMax, 500);
    assert.equal(query.category, "wedding");
  });

  it("detects payment and booking questions", () => {
    assert.equal(parseAssistantQuery("How does payment work?").topic, "payment");
    assert.equal(parseAssistantQuery("How do I cancel a booking?").topic, "booking");
  });
});

describe("contact payload validation", () => {
  it("accepts a normal message", () => {
    assert.deepEqual(
      validateContactPayload({
        name: "Arif Rahman",
        email: "arif@example.com",
        subject: "Booking Support",
        message: "I need catering for 100 guests next Friday.",
      }),
      []
    );
  });

  it("rejects missing name, bad email and short message", () => {
    const errors = validateContactPayload({ name: "", email: "not-an-email", message: "hi" });
    assert.equal(errors.length, 3);
  });

  it("rejects an over-long message", () => {
    const errors = validateContactPayload({
      name: "Arif",
      email: "arif@example.com",
      message: "x".repeat(2001),
    });
    assert.ok(errors.some((e) => e.includes("2000")));
  });
});
