import { MongoClient, type Db } from "mongodb";
import { HttpError } from "../middlewares/errorHandler.js";
import type {
  BookingDoc,
  CategoryDoc,
  ContactMessageDoc,
  PackageDoc,
  PaymentDoc,
  ReviewDoc,
  UserDoc,
} from "../types/databaseCollectionsTypes.js";

let client: MongoClient | null = null;
let database: Db | null = null;
let connecting: Promise<Db> | null = null;

export async function connectToMongoDB() {
  if (database) return database;
  // Cold start: the home page fires several API calls at once.
  // Share one in-flight connection instead of each request opening
  // its own MongoClient and waiting on Atlas separately.
  if (connecting) return connecting;
  connecting = connectOnce().finally(() => {
    connecting = null;
  });
  return connecting;
}

async function connectOnce() {

  const uri = process.env.MONGODB_URI || process.env.MONGODB_DATABASE_URI;
  if (!uri) {
    throw new HttpError(503, "Database is not configured. Set MONGODB_URI in the server .env file.");
  }

  try {
    client = new MongoClient(uri, {
      maxPoolSize: 10,
      minPoolSize: 0,
      maxIdleTimeMS: 60000,
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 10000,
      socketTimeoutMS: 20000,
      retryReads: true,
      retryWrites: true,
    });
    await client.connect();
    database = client.db(process.env.DB_NAME || "CaterPro");
    console.log("You successfully connected to MongoDB!");
    // Indexes make search/filter/booking queries fast. Created once
    // on connect (idempotent) because live data was added by hand,
    // not through the seed script that used to create them.
    void ensureIndexes(database).catch(() => {});
    return database;
  } catch (err) {
    client = null;
    const message = err instanceof Error ? err.message : "unknown error";
    throw new HttpError(503, `Could not connect to MongoDB: ${message}`);
  }
}

// collections - use like: const { bookings, packages } = await getCollections();
export async function getCollections() {
  const db = await connectToMongoDB();
  const users = db.collection<UserDoc>("user");
  const categories = db.collection<CategoryDoc>("categories");
  const packages = db.collection<PackageDoc>("packages");
  const bookings = db.collection<BookingDoc>("bookings");
  const payments = db.collection<PaymentDoc>("payments");
  const reviews = db.collection<ReviewDoc>("reviews");
  const contactMessages = db.collection<ContactMessageDoc>("contactMessages");
  return { users, categories, packages, bookings, payments, reviews, contactMessages };
}

export async function getDb() {
  return connectToMongoDB();
}

export async function closeMongoDB() {
  await client?.close();
  client = null;
  database = null;
}

async function ensureIndexes(db: Db) {
  await Promise.all([
    db.collection("packages").createIndex({ isVisible: 1, isAvailable: 1, category: 1, pricePerPerson: 1 }),
    db.collection("packages").createIndex({ managerId: 1, createdAt: -1 }),
    db.collection("packages").createIndex({ name: "text", description: "text" }),
    db.collection("categories").createIndex({ name: 1 }),
    db.collection("bookings").createIndex({ customerId: 1, createdAt: -1 }),
    db.collection("bookings").createIndex({ managerId: 1, status: 1, createdAt: -1 }),
    db.collection("bookings").createIndex({ status: 1, paymentStatus: 1 }),
    db.collection("payments").createIndex({ customerId: 1, createdAt: -1 }),
    db.collection("payments").createIndex({ managerId: 1, createdAt: -1 }),
    // Unique transaction guards must exist on the live (hand-added)
    // data too, not only when the seed script ran: one Stripe session
    // can never be saved twice, and one booking can never collect two
    // paid payments, even under concurrent verify calls.
    db.collection("payments").createIndex({ stripeSessionId: 1 }, { unique: true, sparse: true }),
    db.collection("payments").createIndex(
      { bookingId: 1 },
      { unique: true, partialFilterExpression: { status: "paid" } }
    ),
    db.collection("reviews").createIndex({ bookingId: 1 }, { unique: true, sparse: true }),
    db.collection("reviews").createIndex({ rating: -1, createdAt: -1 }),
    db.collection("reviews").createIndex({ packageId: 1, createdAt: -1 }),
    db.collection("user").createIndex({ role: 1 }),
    db.collection("contactMessages").createIndex({ createdAt: -1 }),
  ]);
}
