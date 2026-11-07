// Export capabilities are private even when authentication or parameter parsing fails.
const exportDownloadPath = /(\/deletion-export\/download)(?:\/.*)?$/i;

function pathOnly(value: string): string {
  return value.split(/[?#]/, 1)[0] || "/";
}

export function isSensitiveExportDownloadPath(value: string): boolean {
  return exportDownloadPath.test(pathOnly(value));
}

export function sanitizeRequestPath(value: string): string {
  return pathOnly(value).replace(exportDownloadPath, "$1/[redacted]");
}
