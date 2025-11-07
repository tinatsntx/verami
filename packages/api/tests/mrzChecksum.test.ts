import { describe, expect, test } from "vitest";
import { computeMrzChecksum, parseMrz } from "@verami/idv";

describe("MRZ utils", () => {
  test("computes checksum digits", () => {
    expect(computeMrzChecksum("L898902C3")).toBe(6);
    expect(computeMrzChecksum("640812")).toBe(2);
  });

  test("parses MRZ lines", () => {
    const mrz = `P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<
L898902C36UTO7408122F1204159ZE184226B<<<<<10`;
    const parsed = parseMrz(mrz);
    expect(parsed.documentNumber).toBe("ERIKSSON<");
    expect(parsed.checksum).toBe(true);
  });
});
