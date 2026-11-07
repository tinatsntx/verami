import { describe, expect, it } from "vitest";
import { isSensitiveExportDownloadPath, sanitizeRequestPath } from "../src/lib/requestPath";

describe("export path log projection", () => {
  it.each([
    "/v1/account/deletion-export/download/opaque",
    "/v1/account/DELETION-EXPORT/DOWNLOAD/opaque%2Fextra?email=private",
    "/deletion-export/download/opaque%E0%A4%A",
    "/deletion-export/download/opaque/unmatched#fragment",
    "/deletion-export/download",
  ])("redacts capability paths without decoding attacker-controlled parameters: %s", (path) => {
    expect(isSensitiveExportDownloadPath(path)).toBe(true);
    expect(sanitizeRequestPath(path)).toMatch(/\/download\/\[redacted\]$/i);
    expect(sanitizeRequestPath(path)).not.toContain("opaque");
    expect(sanitizeRequestPath(path)).not.toContain("private");
  });
  it.each(["/health", "/v1/account/deletion-export", "/ordinary/download"])("preserves ordinary paths: %s", (path) => {
    expect(isSensitiveExportDownloadPath(path)).toBe(false);
    expect(sanitizeRequestPath(`${path}?token=private`)).toBe(path);
  });
});
