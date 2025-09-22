import type { NextFunction, Request, Response } from "express";
import type { ZodSchema } from "zod";

export type ValidatorTarget = "body" | "query" | "params";

export function validate(schema: ZodSchema, target: ValidatorTarget = "body") {
  return (req: Request, res: Response, next: NextFunction): void => {
    const data = req[target];
    const result = schema.safeParse(data);
    if (!result.success) {
      res.status(400).json({
        ok: false,
        error: "validation_error",
        issues: result.error.issues.map((issue) => ({
          path: issue.path,
          field: issue.path.join("."),
          message: issue.message,
          code: issue.code,
        })),
      });
      return;
    }

    (req as unknown as Record<string, unknown>)[target] = result.data;
    next();
  };
}
