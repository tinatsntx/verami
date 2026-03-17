import type { Express, RequestHandler } from "express";

export const RETIRED_MEMBER_ROUTE_PREFIXES = [
  "/matches",
  "/v1/matches",
  "/conversations",
  "/reports",
  "/verification",
  "/v1/idv",
] as const;

export const RETIRED_MEMBER_ROUTE_MESSAGE =
  "This member product route moved to the canonical apps/backend service and is no longer served from packages/api.";

export function registerRetiredMemberRouteGuards(app: Express): void {
  const handler: RequestHandler = (_req, res) => {
    res.status(410).json({
      error: "legacy_route_retired",
      canonicalBackend: "apps/backend",
      message: RETIRED_MEMBER_ROUTE_MESSAGE,
    });
  };

  RETIRED_MEMBER_ROUTE_PREFIXES.forEach((prefix) => {
    app.use(prefix, handler);
  });
}
