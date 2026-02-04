import { describe, it, expect } from "vitest";

import { computeMrzChecksum, verifyMrzLine, parseMrz } from "./utils/mrz";

describe("mrz utils", () => {
  it("computes checksums deterministically", () => {
    expect(computeMrzChecksum("L898902C3")).toBeTypeOf("number");
  });

  it("verifies a known sample MRZ line", () => {
    // Example from ICAO docs
    expect(verifyMrzLine("L898902C3", "6")).toBe(true);
  });

  it("parses MRZ with valid checksums", () => {
    const mrz = [
      "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<",
      "L898902C36UTO7408122F1204159ZE184226B<<<<<10"
    ].join("\n");

    const parsed = parseMrz(mrz);
    expect(parsed.documentNumber).toBe("L898902C3");
    expect(parsed.birthDate).toBe("740812");
    expect(parsed.expiryDate).toBe("120415");
    expect(parsed.checksum).toBe(true);
  });
});
