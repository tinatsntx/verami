import type { Route } from "@playwright/test";

export const JSON_HEADERS = { "Content-Type": "application/json" } as const;
export const DEFAULT_ORIGIN = "http://127.0.0.1:5173";
export const API_HOST = "https://api.verami.app";

export const CORS_HEADERS = {
  ...JSON_HEADERS,
  "Access-Control-Allow-Origin": DEFAULT_ORIGIN,
  "Access-Control-Allow-Credentials": "true",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Allow-Methods": "GET,POST,PATCH,PUT,DELETE,OPTIONS",
  Vary: "Origin",
} as const;

export function fulfillPreflight(route: Route): boolean {
  if (route.request().method() !== "OPTIONS") {
    return false;
  }
  route.fulfill({
    status: 204,
    headers: CORS_HEADERS,
    body: "",
  });
  return true;
}

export function apiPath(pathPattern: string): RegExp {
  return new RegExp(`^${API_HOST}${pathPattern}$`);
}
