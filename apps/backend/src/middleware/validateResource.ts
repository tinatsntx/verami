import type { NextFunction, Request, Response } from "express";
import { z, type ZodIssue } from "zod";
import { AppError, type ErrorDetails } from "./errors";

type SchemaTargets = {
  body?: z.ZodSchema;
  query?: z.ZodSchema;
  params?: z.ZodSchema;
};

export function validateResource(schema: SchemaTargets) {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      const strictMode = process.env.VALIDATION_STRICT_MODE === "1";
      const applyMode = (value: z.ZodSchema) => {
        if (value instanceof z.ZodObject) {
          return strictMode ? value.strict() : value.passthrough();
        }
        return value;
      };
      if (schema.body) {
        const parsed = applyMode(schema.body).safeParse(req.body);
        if (!parsed.success) {
          throw parsed.error;
        }
        (req as any).body = parsed.data;
      }
      if (schema.query) {
        const parsed = applyMode(schema.query).safeParse(req.query);
        if (!parsed.success) {
          throw parsed.error;
        }
        (req as any).query = parsed.data;
      }
      if (schema.params) {
        const parsed = applyMode(schema.params).safeParse(req.params);
        if (!parsed.success) {
          throw parsed.error;
        }
        (req as any).params = parsed.data;
      }
      next();
    } catch (error: any) {
      const issues: ZodIssue[] = error?.issues ?? [];
      const details: ErrorDetails = issues.length
        ? {
            fields: issues.reduce<Record<string, string[]>>((acc, issue) => {
              const path = issue.path.length ? issue.path.join(".") : "request";
              if (!acc[path]) {
                acc[path] = [];
              }
              acc[path].push(issue.message || "Invalid value");
              return acc;
            }, {}),
            issues: issues.map((issue) => ({
              path: issue.path,
              message: issue.message || "Invalid value",
              code: issue.code,
            })),
          }
        : {};
      next(new AppError(400, "VALIDATION_ERROR", "Invalid request", details));
    }
  };
}
