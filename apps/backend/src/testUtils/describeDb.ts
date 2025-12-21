import { describe } from "vitest";

export const describeDb = (process.env.SKIP_DB_TESTS === "1" ? describe.skip : describe) as typeof describe;
