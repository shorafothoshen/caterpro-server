import { Router } from "express";
import { getCollections } from "../../config/db.js";
import { asyncHandler, HttpError } from "../../middlewares/errorHandler.js";
import type { PackageDoc } from "../../types/databaseCollectionsTypes.js";
import { sendResponse, serializeList } from "../../utils/respond.js";
import { cleanString, parseAssistantQuery } from "../../utils/validate.js";

// ai assistant related apis
const router = Router();

const bdt = (amount: number) => `BDT ${amount.toLocaleString("en-IN")}`;

// POST /api/ai/chat - CaterPro Assistant (mandatory AI feature).
// Real packages are always loaded from the database first, so prices
// are never invented. If GEMINI_API_KEY is set, Gemini writes the
// reply using only that package data. Without a key, or if the Gemini
// call fails, a rule-based reply is built from the same database rows.
// Response shape matches the client: { reply, packages, guests }.
router.post(
  "/chat",
  asyncHandler(async (req, res) => {
    const message = cleanString((req.body ?? {}).message);
    if (!message) throw new HttpError(400, "message is required");

    const query = parseAssistantQuery(message);

    if (query.topic === "payment") {
      return sendResponse(res, 200, "Assistant reply generated", {
        reply:
          "You pay the full amount only after the catering service is completed - no advance, no partial payment. Once the manager marks your event Completed, the Pay Now button appears in your dashboard and the payment is verified on our server before it is marked Paid.",
        packages: [],
        guests: query.guests,
      });
    }
    if (query.topic === "booking") {
      return sendResponse(res, 200, "Assistant reply generated", {
        reply:
          "Booking is simple: choose a package, send a request with your event date, location and guest count, and the catering manager confirms it. The booking then moves through Preparation and In Progress to Completed, and you can cancel free of charge while the request is still Pending.",
        packages: [],
        guests: query.guests,
      });
    }

    const { users, categories, packages, bookings, payments, reviews, contactMessages } = await getCollections();
    const filter: Record<string, unknown> = { isVisible: true, isAvailable: true };
    if (query.category) {
      filter.category = { $regex: `^${query.category}$`, $options: "i" };
    }
    if (query.perPersonMax) {
      filter.pricePerPerson = { $lte: query.perPersonMax };
    }
    const candidates = await packages
      .find(filter)
      .sort({ rating: -1 })
      .limit(50)
      .toArray();

    const matches = candidates
      .filter((pkg) => query.guests >= pkg.minGuests)
      .filter(
        (pkg) => !query.budget || pkg.pricePerPerson * query.guests <= query.budget
      )
      .slice(0, 3);

    if (matches.length === 0) {
      return sendResponse(res, 200, "Assistant reply generated", {
        reply: `I could not find a package matching that exactly for ${query.guests} guests${
          query.budget ? ` within ${bdt(query.budget)}` : ""
        }. Try a slightly higher budget or fewer guests, and I will suggest the closest options from our available packages.`,
        packages: [],
        guests: query.guests,
      });
    }

    const ruleReply = query.budget
      ? `For ${query.guests} guests within ${bdt(query.budget)}, these packages fit your budget: ${matches
          .map(
            (pkg) =>
              `${pkg.name} at ${bdt(pkg.pricePerPerson)} per person (total ${bdt(
                pkg.pricePerPerson * query.guests
              )})`
          )
          .join("; ")}.`
      : `Here are suitable ${query.category ? `${query.category} ` : ""}packages for ${
          query.guests
        } guests: ${matches
          .map(
            (pkg) =>
              `${pkg.name} at ${bdt(pkg.pricePerPerson)} per person (total ${bdt(
                pkg.pricePerPerson * query.guests
              )})`
          )
          .join("; ")}.`;

    const reply = (await askGemini(message, query.guests, matches)) || ruleReply;

    return sendResponse(res, 200, "Assistant reply generated", {
      reply,
      packages: serializeList(matches),
      guests: query.guests,
    });
  })
);

async function askGemini(
  message: string,
  guests: number,
  packages: PackageDoc[]
): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  const model = process.env.GEMINI_MODEL || "gemini-2.0-flash";

  const packageContext = packages.map((pkg) => ({
    id: String(pkg._id),
    name: pkg.name,
    category: pkg.category,
    pricePerPerson: pkg.pricePerPerson,
    minGuests: pkg.minGuests,
    totalForGuests: pkg.pricePerPerson * guests,
    businessName: pkg.businessName,
    menuItems: pkg.menuItems.map((item) => item.name),
  }));

  const prompt = [
    "You are the CaterPro Assistant for a catering service management platform in Bangladesh.",
    "Recommend only from the real packages listed below. Never invent package names, prices or availability.",
    "Prices are fixed per person in BDT. Payment is full, only after the event is completed, verified on the server.",
    `The customer asked: "${message}" for about ${guests} guests.`,
    `Available packages (JSON): ${JSON.stringify(packageContext)}`,
    "Reply in 2-4 friendly sentences, mention each recommended package with its per person price and the total for the guest count.",
  ].join("\n");

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (!response.ok) return null;
    const json = (await response.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = json.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("").trim();
    return text || null;
  } catch {
    return null;
  }
}

export default router;
