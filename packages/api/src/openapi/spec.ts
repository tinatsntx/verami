import fs from "node:fs";
import path from "node:path";
import yaml from "yaml";

function resolveSpecPath() {
  const compiled = path.join(__dirname, "..", "openapi", "openapi.yaml");
  if (fs.existsSync(compiled)) return compiled;
  return path.join(process.cwd(), "packages", "api", "src", "openapi", "openapi.yaml");
}

export const openApiDocument = yaml.parse(fs.readFileSync(resolveSpecPath(), "utf-8"));
