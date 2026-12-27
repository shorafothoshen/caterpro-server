import type { NextFunction, Request, RequestHandler, Response } from "express";

export class HttpError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({
    success: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
) {
  if (err instanceof HttpError) {
    return res.status(err.statusCode).json({ success: false, message: err.message });
  }
  if (err instanceof SyntaxError) {
    return res.status(400).json({ success: false, message: "Invalid JSON body" });
  }
  const message = err instanceof Error ? err.message : "Internal server error";
  const body: Record<string, unknown> = { success: false, message };
  if (process.env.NODE_ENV !== "production" && err instanceof Error) {
    body.stack = err.stack;
  }
  return res.status(500).json(body);
}
