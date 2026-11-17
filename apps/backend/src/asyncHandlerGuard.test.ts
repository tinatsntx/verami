import express from "express";
import { describe, expect, it } from "vitest";

import { createApp } from "./app";
import { mountEmailRoutes } from "./server/authEmail";
import { router as stripeRouter } from "./routes/stripe";

// Express 4 does not catch a rejected promise returned by a handler, so every
// async route handler or middleware must be wrapped with `asyncHandler`
// (middleware/errors.ts), which returns a plain function and forwards the
// rejection to `next()`. A native async function in the router stack means an
// error thrown inside it becomes an unhandled rejection.
//
// Third-party middleware that is async but handles its own errors is
// allowlisted here by name with a one-line reason. Never allowlist project code.
const THIRD_PARTY_ASYNC_ALLOWLIST: Array<{ name: string; reason: string; matches: (fn: any) => boolean }> = [
  {
    name: "express-rate-limit middleware (handleAsyncErrors wrapper)",
    reason: "its own try/catch forwards every rejection to next()",
    matches: (fn) => typeof fn.resetKey === "function" && typeof fn.getKey === "function",
  },
];

function isAllowlisted(fn: unknown): boolean {
  return THIRD_PARTY_ASYNC_ALLOWLIST.some((entry) => entry.matches(fn));
}

type Layer = {
  name?: string;
  handle: any;
  method?: string;
  regexp?: RegExp & { fast_slash?: boolean };
  route?: { path: string; stack: Layer[] };
};

function layerPrefix(layer: Layer): string {
  const regexp = layer.regexp;
  if (!regexp || regexp.fast_slash) return "";
  return regexp.source
    .replace(/^\^/, "")
    .replace(/\\\/\?\(\?=\\\/\|\$\)$/, "")
    .replace(/\(\?=\\\/\|\$\)$/, "")
    .replace(/\\\//g, "/");
}

function isNativeAsync(fn: unknown): fn is (...args: unknown[]) => unknown {
  return typeof fn === "function" && fn.constructor?.name === "AsyncFunction";
}

function collectAsyncOffenders(stack: Layer[], prefix = "", out: string[] = []): string[] {
  for (const layer of stack) {
    if (layer.route) {
      const routePath = prefix + layer.route.path;
      for (const routeLayer of layer.route.stack) {
        if (!isNativeAsync(routeLayer.handle)) continue;
        if (isAllowlisted(routeLayer.handle)) continue;
        const method = (routeLayer.method ?? "all").toUpperCase();
        out.push(`${method} ${routePath} (${routeLayer.handle.name || "anonymous"})`);
      }
      continue;
    }

    const mountPath = prefix + layerPrefix(layer);
    if (Array.isArray(layer.handle?.stack)) {
      collectAsyncOffenders(layer.handle.stack, mountPath, out);
      continue;
    }

    if (isNativeAsync(layer.handle) && !isAllowlisted(layer.handle)) {
      out.push(`USE ${mountPath || "/"} (${layer.handle.name || "anonymous"})`);
    }
  }
  return out;
}

function routerStack(app: express.Express): Layer[] {
  return ((app as any)._router?.stack ?? []) as Layer[];
}

describe("async handler guard", () => {
  it("registers no native async route handler or middleware without asyncHandler", () => {
    const app = createApp();
    mountEmailRoutes(app);

    // The Stripe router is only mounted when Stripe is enabled; check it anyway.
    const stripeApp = express();
    stripeApp.use("/api/stripe", stripeRouter);

    const offenders = [
      ...collectAsyncOffenders(routerStack(app)),
      ...collectAsyncOffenders(routerStack(stripeApp)),
    ];

    expect(
      offenders,
      `Wrap these with asyncHandler from middleware/errors:\n${offenders.join("\n")}`,
    ).toEqual([]);
  });
});
