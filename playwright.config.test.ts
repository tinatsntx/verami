import { describe, it, expect } from "vitest";
import config from "./playwright.config";

describe("playwright.config.ts", () => {
  it("should have the correct test directory", () => {
    expect(config.testDir).toBe("apps/web/tests/e2e");
  });

  it("should have the correct timeouts", () => {
    expect(config.timeout).toBe(60_000);
    expect(config.expect?.timeout).toBe(10_000);
  });

  it("should have the correct use configurations", () => {
    expect(config.use?.baseURL).toBe("http://127.0.0.1:5173");
    expect(config.use?.serviceWorkers).toBe("block");
    expect(config.use?.trace).toBe("on-first-retry");
    expect(config.use?.screenshot).toBe("only-on-failure");
    expect(config.use?.video).toBe("retain-on-failure");
  });

  it("should have the correct web server configurations", () => {
    expect(config.webServer?.command).toBe("npm run dev -- --host 127.0.0.1 --port 5173");
    expect(config.webServer?.cwd).toBe("apps/web");
    expect(config.webServer?.url).toBe("http://127.0.0.1:5173/");
    expect(config.webServer?.reuseExistingServer).toBe(!process.env.CI);
    expect(config.webServer?.stdout).toBe("pipe");
    expect(config.webServer?.stderr).toBe("pipe");
  });
});
