import "dotenv/config";
import { closeMongoDB, connectToMongoDB } from "../src/config/db.js";
import { buildSeedPackages, seedCategories } from "./seed-data.js";

// Idempotent seed: running it again updates the same documents.
// Usage: set MONGODB_URI in .env, then run: npm run seed
//
// v3: re-running the seed no longer resets managerId, rating,
// totalBookings or totalReviews on packages that already exist - those
// are only set on first insert, so real ownership and real counters
// survive a reseed. To give the seeded packages to a real manager,
// create the manager account first (register in the client, promote
// the role to manager), copy that user id from Atlas, set
// SEED_MANAGER_ID=<that id> in this server .env, then run the seed.
// An explicitly set SEED_MANAGER_ID is applied on every seed run, so
// it also fixes packages seeded earlier with the placeholder.
async function seed() {
  const db = await connectToMongoDB();
  const now = new Date();

  for (const category of seedCategories) {
    await db.collection<any>("categories").updateOne(
      { _id: category._id },
      {
        $set: { ...category, updatedAt: now },
        $setOnInsert: { createdAt: now },
      },
      { upsert: true }
    );
  }
  console.log(`Seeded ${seedCategories.length} categories`);

  const seedManagerId = (process.env.SEED_MANAGER_ID ?? "").trim();
  const packages = buildSeedPackages(now, seedManagerId || undefined);
  for (const pkg of packages) {
    // Preserve ownership and counters on update: managerId, rating,
    // totalBookings and totalReviews are insert-only, unless
    // SEED_MANAGER_ID was explicitly set to (re)assign the packages.
    const { createdAt, managerId, rating, totalBookings, totalReviews, ...rest } = pkg;
    await db.collection<any>("packages").updateOne(
      { _id: pkg._id },
      {
        $set: seedManagerId ? { ...rest, managerId } : rest,
        // managerId must not appear in both operators (Mongo conflict).
        $setOnInsert: seedManagerId
          ? { createdAt, rating, totalBookings, totalReviews }
          : { createdAt, managerId, rating, totalBookings, totalReviews },
      },
      { upsert: true }
    );
  }
  console.log(
    `Seeded ${packages.length} packages (managerId: ${seedManagerId || "seed-manager placeholder, existing owners preserved"})`
  );

  await Promise.all([
    db.collection<any>("packages").createIndex({ name: "text" }),
    db.collection<any>("packages").createIndex({ category: 1, pricePerPerson: 1 }),
    db.collection<any>("packages").createIndex({ managerId: 1 }),
    db.collection("bookings").createIndex({ customerId: 1, createdAt: -1 }),
    db.collection("bookings").createIndex({ managerId: 1, status: 1 }),
    db.collection("payments").createIndex({ stripeSessionId: 1 }, { unique: true }),
    db
      .collection("payments")
      .createIndex(
        { bookingId: 1 },
        { unique: true, partialFilterExpression: { status: "paid" } }
      ),
    db.collection("reviews").createIndex({ bookingId: 1 }, { unique: true }),
    db.collection("user").createIndex({ role: 1 }),
  ]);
  console.log("Indexes created");
  if (!seedManagerId) {
    console.log(
      "Note: seeded packages keep their existing managerId (seed-manager on first insert). Set SEED_MANAGER_ID in .env to a real manager user id and re-run the seed to assign them, or create a package as the manager, before testing the manager dashboard."
    );
  }

  await closeMongoDB();
}

seed().catch(async (error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  await closeMongoDB();
  process.exit(1);
});
