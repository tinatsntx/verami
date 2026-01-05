import { afterEach, beforeEach, vi } from "vitest";

process.env.NODE_ENV = "test";
process.env.SKIP_LAUNCH_GATE = "1";

beforeEach(() => {
  process.env.NODE_ENV = "test";
  process.env.SKIP_LAUNCH_GATE = "1";
});

afterEach(() => {
  vi.clearAllMocks();
});
