import type { NextFunction, Request, Response } from "express";
import { z, type ZodIssue, type ZodSchema } from "zod";

import { AppError, type ErrorDetails } from "./errors";

export type ValidatorTarget = "body" | "query" | "params";

const strictMode = process.env.VALIDATION_STRICT_MODE === "1";

const applyValidationMode = (schema: ZodSchema): ZodSchema => {
  if (schema instanceof z.ZodObject) {
    return strictMode ? schema.strict() : schema.passthrough();
  }
  return schema;
};

const buildValidationDetails = (issues: ZodIssue[]): ErrorDetails => {
  const fields: Record<string, string[]> = {};
  issues.forEach((issue) => {
    const path = issue.path.length ? issue.path.join(".") : "request";
    if (!fields[path]) {
      fields[path] = [];
    }
    fields[path].push(issue.message || "Invalid value");
  });

  return {
    fields,
    issues: issues.map((issue) => ({
      path: issue.path,
      message: issue.message || "Invalid value",
      code: issue.code,
    })),
  };
};

function validateTarget(schema: ZodSchema, target: ValidatorTarget) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const data = req[target];
    const result = applyValidationMode(schema).safeParse(data);
    if (!result.success) {
      return next(new AppError(400, "VALIDATION_ERROR", "Invalid request", buildValidationDetails(result.error.issues)));
    }

    (req as unknown as Record<string, unknown>)[target] = result.data;
    next();
  };
}

export function validate(schema: ZodSchema, target: ValidatorTarget = "body") {
  return validateTarget(schema, target);
}

export function validateBody(schema: ZodSchema) {
  return validateTarget(schema, "body");
}

export function validateQuery(schema: ZodSchema) {
  return validateTarget(schema, "query");
}

export function validateParams(schema: ZodSchema) {
  return validateTarget(schema, "params");
}
