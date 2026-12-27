import { MongoClient, type Db } from "mongodb";
import { HttpError } from "../middlewares/errorHandler.js";

let client: MongoClient | null = null;
let db: Db | null = null;
let connecting: Promise<Db> | null = null;

export async function connectToMongoDB(): Promise<Db> {
  if (db) return db;
  if (connecting) return connecting;

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new HttpError(
      503,
      "Database is not configured. Set MONGODB_URI in the server .env file."
    );
  }

  connecting = (async () => {
    client = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 });
    await client.connect();
    db = client.db(process.env.DB_NAME || "caterpro");
    console.log(`MongoDB connected (database: ${db.databaseName})`);
    return db;
  })();

  try {
    return await connecting;
  } catch (error) {
    connecting = null;
    client = null;
    const detail = error instanceof Error ? error.message : "unknown error";
    throw new HttpError(503, `Could not connect to MongoDB: ${detail}`);
  }
}

/** Lazily connects on first use so /api/health works without a database. */
export async function getDb(): Promise<Db> {
  return connectToMongoDB();
}

export async function closeMongoDB(): Promise<void> {
  await client?.close();
  client = null;
  db = null;
  connecting = null;
}
