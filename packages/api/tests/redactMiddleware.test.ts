import { describe, expect, test, vi } from "vitest";
import { Request, Response, NextFunction } from "express";
import { redactRequestMiddleware } from "../src/middleware/redact";

describe("redactRequestMiddleware", () => {
  test("does nothing when req.body is undefined", () => {
    const req = {} as Request;
    const res = {} as Response;
    const next = vi.fn() as NextFunction;

    redactRequestMiddleware(req, res, next);

    expect(req.redactedBody).toBeUndefined();
    expect(next).toHaveBeenCalledTimes(1);
  });

  test("does nothing when req.body is a primitive (string)", () => {
    const req = { body: "not an object" } as unknown as Request;
    const res = {} as Response;
    const next = vi.fn() as NextFunction;

    redactRequestMiddleware(req, res, next);

    expect(req.redactedBody).toBeUndefined();
    expect(next).toHaveBeenCalledTimes(1);
  });

  test("does nothing when req.body is null", () => {
    const req = { body: null } as unknown as Request;
    const res = {} as Response;
    const next = vi.fn() as NextFunction;

    redactRequestMiddleware(req, res, next);

    expect(req.redactedBody).toBeUndefined();
    expect(next).toHaveBeenCalledTimes(1);
  });

  test("redacts PII from flat objects", () => {
    const req = {
      body: {
        name: "John Doe",
        email: "john.doe@example.com",
        phone: "+1 555-123-4567",
        other: "some data"
      }
    } as unknown as Request;
    const res = {} as Response;
    const next = vi.fn() as NextFunction;

    redactRequestMiddleware(req, res, next);

    expect(req.redactedBody).toEqual({
      name: "John Doe",
      email: "[redacted-email]",
      phone: "+[redacted-phone]",
      other: "some data"
    });
    expect(next).toHaveBeenCalledTimes(1);
  });

  test("redacts PII from nested objects and arrays", () => {
    const req = {
      body: {
        user: {
          email: "test@example.com",
          details: {
            phone: "555-987-6543"
          }
        },
        contacts: [
          { email: "contact1@example.org" },
          { phone: "(555) 111-2222" }
        ],
        mixedArray: [
          "test2@example.com",
          "normal string",
          "+44 7700 900077"
        ]
      }
    } as unknown as Request;
    const res = {} as Response;
    const next = vi.fn() as NextFunction;

    redactRequestMiddleware(req, res, next);

    expect(req.redactedBody).toEqual({
      user: {
        email: "[redacted-email]",
        details: {
          phone: "[redacted-phone]"
        }
      },
      contacts: [
        { email: "[redacted-email]" },
        { phone: "([redacted-phone]" }
      ],
      mixedArray: [
        "[redacted-email]",
        "normal string",
        "+44 7700 900077"
      ]
    });
    expect(next).toHaveBeenCalledTimes(1);
  });

  test("does not mutate original req.body", () => {
    const originalBody = {
      email: "test@example.com",
      nested: {
        phone: "555-123-4567"
      }
    };

    // Deep clone to ensure we check the exact original state
    const bodyCopy = JSON.parse(JSON.stringify(originalBody));

    const req = { body: originalBody } as unknown as Request;
    const res = {} as Response;
    const next = vi.fn() as NextFunction;

    redactRequestMiddleware(req, res, next);

    expect(req.body).toEqual(bodyCopy);
    expect(req.redactedBody).not.toBe(req.body); // Should be a new object reference
  });
});
