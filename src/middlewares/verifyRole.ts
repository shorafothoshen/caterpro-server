import type { NextFunction, Request, Response } from "express";
import { HttpError } from "./errorHandler.js";
import { getUserRole } from "./verifyToken.js";

export function verifyRole(...roles: string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new HttpError(401, "Unauthorized. Please log in to continue."));
    }
    if (!roles.includes(getUserRole(req))) {
      return next(
        new HttpError(403, "Forbidden. Your account role cannot do this.")
      );
    }
    next();
  };
}
