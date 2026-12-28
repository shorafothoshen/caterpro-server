import "dotenv/config";
import app from "../app.js";
import { connectToMongoDB } from "./db.js";

const port = Number(process.env.PORT || 5000);

// On Vercel the app is exported as a serverless handler and the
// database connects lazily on the first request. Locally we connect
// at startup for a clear log, but the server still listens (and
// /api/health still answers) if the database is not configured yet.
if (!process.env.VERCEL) {
  connectToMongoDB().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "unknown error";
    console.warn(`Database not connected yet: ${message}`);
    console.warn("Set MONGODB_URI in .env, then restart. Health route still works.");
  });

  app.listen(port, () => {
    if (!(process.env.STRIPE_SECRET_KEY ?? "").trim()) {
      console.warn(
        "STRIPE_SECRET_KEY is missing in caterpro-server/.env - Stripe payment verification will fail until it is added and the server is restarted."
      );
    }
    console.log(`CaterPro server listening on http://localhost:${port}`);
    console.log(`Health check: http://localhost:${port}/api/health`);
  });
}

export default app;
