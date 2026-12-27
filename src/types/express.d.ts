import type { JWTPayload } from "jose";

declare global {
  namespace Express {
    interface Request {
      user?: JWTPayload & {
        role?: string;
        name?: string;
        email?: string;
      };
    }
  }
}

export {};
