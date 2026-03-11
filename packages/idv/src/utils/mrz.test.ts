import { describe, it, expect } from "vitest";
import { computeMrzChecksum, verifyMrzLine, parseMrz } from "./mrz";

describe("mrz utils", () => {
  describe("computeMrzChecksum", () => {
    it("computes the correct checksum for standard strings", () => {
      // Data from a standard passport MRZ
      // Line: L898902C36UTO7408122F1204159ZE184226B<<<<<10
      // Document Number: L898902C3, Checksum: 6
      expect(computeMrzChecksum("L898902C3")).toBe(6);

      // Birth Date: 740812, Checksum: 2
      expect(computeMrzChecksum("740812")).toBe(2);

      // Expiry Date: 120415, Checksum: 9
      expect(computeMrzChecksum("120415")).toBe(9);
    });

    it("handles filler characters (<) correctly", () => {
      expect(computeMrzChecksum("ZE184226B<<<<<")).toBe(7);
      expect(computeMrzChecksum("<<<<<<<<<")).toBe(8);
    });

    it("filters out invalid characters and treats them properly", () => {
      // Replace some characters with invalid symbols (e.g. spaces, special chars not in MRZ)
      // "L898902C3" without non-alphanumeric/filler should be the same as "L898902C3"
      // the original code replaces /[^0-9A-Z<]/gi with ""
      expect(computeMrzChecksum("L898902C3!@#")).toBe(computeMrzChecksum("L898902C3"));
      expect(computeMrzChecksum("74-08-12")).toBe(computeMrzChecksum("740812"));
    });

    it("handles empty strings", () => {
      expect(computeMrzChecksum("")).toBe(0);
    });
  });

  describe("verifyMrzLine", () => {
    it("returns true for matching checksums", () => {
      expect(verifyMrzLine("L898902C3", "6")).toBe(true);
      expect(verifyMrzLine("740812", "2")).toBe(true);
      expect(verifyMrzLine("120415", "9")).toBe(true);
    });

    it("returns false for mismatching checksums", () => {
      expect(verifyMrzLine("L898902C3", "7")).toBe(false);
      expect(verifyMrzLine("740812", "3")).toBe(false);
      expect(verifyMrzLine("120415", "8")).toBe(false);
    });
  });

  describe("parseMrz", () => {
    it("successfully parses a valid 2-line MRZ string", () => {
      const mrz = [
        "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<",
        "L898902C36UTO7408122F1204159ZE184226B<<<<<10"
      ].join("\n");

      const result = parseMrz(mrz);
      expect(result).toEqual({
        documentNumber: "L898902C3",
        birthDate: "740812",
        expiryDate: "120415",
        checksum: true
      });
    });

    it("successfully parses a valid MRZ with Windows line endings", () => {
      const mrz = [
        "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<",
        "L898902C36UTO7408122F1204159ZE184226B<<<<<10"
      ].join("\r\n");

      const result = parseMrz(mrz);
      expect(result.checksum).toBe(true);
    });

    it("throws an error if MRZ has fewer than 2 lines", () => {
      const mrz = "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<";
      expect(() => parseMrz(mrz)).toThrowError("MRZ must include at least two lines");
    });

    it("returns checksum false if document checksum is invalid", () => {
      // Changed document checksum from 6 to 7
      const mrz = [
        "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<",
        "L898902C37UTO7408122F1204159ZE184226B<<<<<10"
      ].join("\n");

      const result = parseMrz(mrz);
      expect(result.checksum).toBe(false);
      expect(result.documentNumber).toBe("L898902C3");
    });

    it("returns checksum false if birth date checksum is invalid", () => {
      // Changed birth checksum from 2 to 3
      const mrz = [
        "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<",
        "L898902C36UTO7408123F1204159ZE184226B<<<<<10"
      ].join("\n");

      const result = parseMrz(mrz);
      expect(result.checksum).toBe(false);
      expect(result.birthDate).toBe("740812");
    });

    it("returns checksum false if expiry date checksum is invalid", () => {
      // Changed expiry checksum from 9 to 8
      const mrz = [
        "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<",
        "L898902C36UTO7408122F1204158ZE184226B<<<<<10"
      ].join("\n");

      const result = parseMrz(mrz);
      expect(result.checksum).toBe(false);
      expect(result.expiryDate).toBe("120415");
    });

    it("returns checksum false if dates are not correct length", () => {
      // Shifted everything left by 1 character by removing the 'O' in 'UTO'
      const mrz = [
        "P<UTOERIKSSON<<ANNA<MARIA<<<<<<<<<<<<<<<<<<<",
        "L898902C36UT7408122F1204159ZE184226B<<<<<10<"
      ].join("\n");

      const result = parseMrz(mrz);
      // Birth Date would be extracted as "T74081" (len 6)
      // Expiry Date would be extracted as "F12041" (len 6)
      // While length is 6, checksum will likely fail, or it tests string extraction robustness.
      expect(result.checksum).toBe(false);
    });
  });
});
