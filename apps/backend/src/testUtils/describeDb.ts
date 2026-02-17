import { describe } from "vitest";

export const describeDb = ((name: Parameters<typeof describe>[0], factory: Parameters<typeof describe>[1]) => {
  const shouldSkipDbSuite = process.env.SKIP_DB_TESTS === "1" || !process.env.DATABASE_URL;
  if (shouldSkipDbSuite) {
    // Do not evaluate the suite body when DB tests are disabled/unavailable.
    return describe.skip(name, () => {});
  }

  return describe(name, factory);
}) as typeof describe;
