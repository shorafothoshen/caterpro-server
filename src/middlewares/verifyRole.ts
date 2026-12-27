import type { NextFunction, Request, Response } from "express";

// must call these middlewares after verifyToken.
// Role comes from the JWT token - req.user.role

export async function verifyCustomer(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role !== "customer") {
    res.status(403).send({ success: false, message: "Forbidden" });
    return;
  }
  next();
}

export async function verifyManager(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role !== "manager") {
    res.status(403).send({ success: false, message: "Forbidden" });
    return;
  }
  next();
}

export async function verifyAdmin(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role !== "admin") {
    res.status(403).send({ success: false, message: "Forbidden" });
    return;
  }
  next();
}

export async function verifyManagerOrAdmin(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role !== "manager" && req.user?.role !== "admin") {
    res.status(403).send({ success: false, message: "Forbidden" });
    return;
  }
  next();
}

export async function verifyCustomerOrAdmin(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role !== "customer" && req.user?.role !== "admin") {
    res.status(403).send({ success: false, message: "Forbidden" });
    return;
  }
  next();
}
