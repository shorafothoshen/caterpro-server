import type { NextFunction, Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify } from "jose";

// BetterAuth runs in the client app. The client sends a JWT token,
// this server only verifies that token and reads the role from it.
let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

function getJwks() {
  if (!jwks) {
    const clientUrl = (process.env.CLIENT_URL || "http://localhost:3000").replace(/\/$/, "");
    jwks = createRemoteJWKSet(new URL(`${clientUrl}/api/auth/jwks`));
  }
  return jwks;
}

export async function verifyToken(req: Request, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader) {
    res.status(401).send({ success: false, message: "Unauthorized" });
    return;
  }
  const token = authHeader.split(" ")[1];
  if (!token) {
    res.status(401).send({ success: false, message: "Unauthorized" });
    return;
  }

  try {
    const clientUrl = (process.env.CLIENT_URL || "http://localhost:3000").replace(/\/$/, "");
    const { payload } = await jwtVerify(token, getJwks(), {
      issuer: clientUrl,
      audience: "caterpro-api",
    });
    if (payload.isActive === false) {
      res.status(403).send({ success: false, message: "Account is deactivated" });
      return;
    }
    req.user = {
      id: String(payload.sub || ""),
      email: typeof payload.email === "string" ? payload.email : "",
      name: typeof payload.name === "string" ? payload.name : "",
      role: typeof payload.role === "string" ? payload.role : "customer",
    };
    next();
  } catch {
    res.status(401).send({ success: false, message: "Unauthorized" });
  }
}

export function getUserId(req: Request): string {
  return req.user?.id || "";
}

export function getUserRole(req: Request): string {
  return req.user?.role || "";
}
