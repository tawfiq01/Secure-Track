import type { NextFunction, Request, Response } from "express";
import { randomUUID } from "node:crypto";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { AppError, Errors } from "../lib/errors.js";

// API-10: errors use RFC 7807 problem details — type, title, status, detail,
// code (ST-xxxx), correlation_id, and for validation an errors[] array.
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  const correlationId = req.get("x-correlation-id") ?? randomUUID();

  if (err instanceof ZodError) {
    return res.status(422).json({
      type: "/problems/validation",
      title: "The request is not valid",
      status: 422,
      code: "ST-7001",
      correlation_id: correlationId,
      errors: err.issues.map((issue) => ({
        field: issue.path.join("."),
        message: issue.message,
      })),
    });
  }

  // Translate Prisma's own constraint violations into the SRS's ST-code
  // vocabulary (Section 34.2 VR-13, VR-14) so individual services don't each
  // need to catch and re-map these by hand.
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") {
      const target = Array.isArray(err.meta?.target) ? err.meta.target.join(", ") : "value";
      const dup = Errors.duplicate(target);
      return res.status(dup.httpStatus).json({
        type: `/problems/${dup.code.toLowerCase()}`,
        title: dup.message,
        status: dup.httpStatus,
        code: dup.code,
        correlation_id: correlationId,
      });
    }
    if (err.code === "P2003" || err.code === "P2025") {
      return res.status(422).json({
        type: "/problems/st-2102",
        title: "A referenced record does not exist",
        status: 422,
        code: "ST-2102",
        correlation_id: correlationId,
      });
    }
  }

  if (err instanceof AppError) {
    return res.status(err.httpStatus).json({
      type: `/problems/${err.code.toLowerCase()}`,
      title: err.message,
      status: err.httpStatus,
      code: err.code,
      correlation_id: correlationId,
      ...(err.details ?? {}),
    });
  }

  // EH-06: an unexpected error never leaks internals; the detail lives in the
  // server log against the same correlation id.
  console.error(`[${correlationId}]`, err);
  const unexpected = Errors.unexpected(correlationId);
  res.status(unexpected.httpStatus).json({
    type: "/problems/st-9000",
    title: unexpected.message,
    status: unexpected.httpStatus,
    code: unexpected.code,
    correlation_id: correlationId,
  });
}
