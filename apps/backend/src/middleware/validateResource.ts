import type { NextFunction, Request, Response } from "express";
import { z } from "zod";
import { AppError } from "./errors";

type SchemaTargets = {
  body?: z.ZodSchema;
  query?: z.ZodSchema;
  params?: z.ZodSchema;
};

export function validateResource(schema: SchemaTargets) {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      if (schema.body) {
        const parsed = schema.body.parse(req.body);
        (req as any).body = parsed;
      }
      if (schema.query) {
        const parsed = schema.query.parse(req.query);
        (req as any).query = parsed;
      }
      if (schema.params) {
        const parsed = schema.params.parse(req.params);
        (req as any).params = parsed;
      }
      next();
    } catch (error: any) {
      const issues = error?.issues ?? [];
      next(new AppError(400, "validation_error", "Invalid request", issues));
    }
  };
}
