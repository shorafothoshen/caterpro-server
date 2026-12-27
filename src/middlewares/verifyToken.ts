import type { NextFunction, Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import { HttpError } from "./errorHandler.js";

// BetterAuth runs in the client app. This server only verifies the JWTs
// it issues, using the client JWKS endpoint (MentorLagbe pattern).
let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks() {
  if (!jwks) {
    const clientUrl = (process.env.CLIENT_URL || "http://localhost:3000").replace(/\/$/, "");
    jwks = createRemoteJWKSet(new URL(`${clientUrl}/api/auth/jwks`));
  }
  return jwks;
}

export async function verifyToken(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    if (!token) {
      throw new HttpError(401, "Unauthorized. Please log in to continue.");
    }
    const { payload } = await jwtVerify(token, getJwks());
    req.user = payload as JWTPayload & { role?: string; name?: string; email?: string };
    next();
  } catch (error) {
    if (error instanceof HttpError) return next(error);
    return next(new HttpError(401, "Unauthorized. Your session is invalid or expired."));
  }
}

export function getUserId(req: Request): string {
  const user = req.user as (JWTPayload & { id?: string }) | undefined;
  return String(user?.sub || user?.id || "");
}

export function getUserRole(req: Request): string {
  return String(req.user?.role || "");
}
