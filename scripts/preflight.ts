import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";

type Options = {
  endpoint?: string;
  envFiles: string[];
  schemaPath: string;
  migrationsDir: string;
  roots: string[];
};

const DEFAULT_ENV_FILES = [".env", ".env.local"];
const REQUIRED_ENV_FILE = ".env.example";
const DEFAULT_SCHEMA_PATH = path.join("apps", "backend", "prisma", "schema.prisma");
const DEFAULT_MIGRATIONS_DIR = path.join("apps", "backend", "prisma", "migrations");
const DEFAULT_ROOTS = ["apps", "packages"];
const MAX_FILE_SIZE = 2 * 1024 * 1024;

const FILE_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
  ".yml",
  ".yaml",
  ".md"
]);

const IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".next",
  ".turbo",
  ".cache"
]);

function normalizePath(input: string): string {
  return input.replace(/\\/g, "/");
}

function parseEnvKeys(text: string): string[] {
  const keys: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    let trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    if (trimmed.startsWith("export ")) {
      trimmed = trimmed.slice("export ".length).trim();
    }
    const match = /^([A-Za-z0-9_]+)\s*=/.exec(trimmed);
    if (match) {
      keys.push(match[1]);
    }
  }
  return keys;
}

function readEnvKeys(filePath: string): string[] {
  if (!fs.existsSync(filePath)) return [];
  const content = fs.readFileSync(filePath, "utf8");
  return parseEnvKeys(content);
}

function checkEnvPresence(rootDir: string, envFiles: string[]) {
  const requiredPath = path.join(rootDir, REQUIRED_ENV_FILE);
  const requiredKeys = readEnvKeys(requiredPath);
  if (!requiredKeys.length) {
    console.warn("[preflight] No required env vars found in .env.example.");
    return;
  }

  const providedKeys = new Set<string>();
  Object.keys(process.env).forEach((key) => providedKeys.add(key));

  for (const envFile of envFiles) {
    const resolved = path.isAbsolute(envFile) ? envFile : path.join(rootDir, envFile);
    readEnvKeys(resolved).forEach((key) => providedKeys.add(key));
  }

  const missing = requiredKeys.filter((key) => !providedKeys.has(key));
  if (missing.length) {
    console.warn(`[preflight] Missing env vars (${missing.length}): ${missing.join(", ")}`);
  } else {
    console.log("[preflight] Env vars: ok");
  }
}

function extractGitPaths(statusOutput: string): string[] {
  return statusOutput
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.slice(3).trim())
    .map((entry) => {
      const arrowIndex = entry.indexOf("->");
      if (arrowIndex >= 0) {
        return entry.slice(arrowIndex + 2).trim();
      }
      return entry;
    })
    .map(normalizePath);
}

function checkPrismaDrift(rootDir: string, schemaPath: string, migrationsDir: string) {
  const resolvedSchema = path.isAbsolute(schemaPath) ? schemaPath : path.join(rootDir, schemaPath);
  const resolvedMigrations = path.isAbsolute(migrationsDir)
    ? migrationsDir
    : path.join(rootDir, migrationsDir);
  if (!fs.existsSync(resolvedSchema)) {
    console.warn("[preflight] Prisma schema not found.");
    return;
  }
  if (!fs.existsSync(resolvedMigrations)) {
    console.warn("[preflight] Prisma migrations directory not found.");
  }

  const result = spawnSync("git", ["status", "--porcelain"], {
    cwd: rootDir,
    encoding: "utf8"
  });

  if (result.status !== 0) {
    console.warn("[preflight] Git status unavailable; skip migration hint.");
    return;
  }

  const paths = extractGitPaths(result.stdout || "");
  const schemaRel = normalizePath(path.relative(rootDir, resolvedSchema));
  const migrationsRel = normalizePath(path.relative(rootDir, resolvedMigrations));
  const schemaChanged = paths.some((entry) => entry === schemaRel);
  const migrationChanged = paths.some((entry) => entry.startsWith(`${migrationsRel}/`));

  if (schemaChanged && !migrationChanged) {
    console.warn("[preflight] Schema changed without a migration. Check prisma migrations.");
  } else {
    console.log("[preflight] Prisma migration hint: ok");
  }
}

function walkFiles(dir: string, results: string[]) {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      walkFiles(path.join(dir, entry.name), results);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!FILE_EXTENSIONS.has(ext)) continue;
      const filePath = path.join(dir, entry.name);
      try {
        const stat = fs.statSync(filePath);
        if (stat.size > MAX_FILE_SIZE) continue;
        results.push(filePath);
      } catch {
        continue;
      }
    }
  }
}

type Match = { file: string; lines: number[] };

function scanForEndpoint(rootDir: string, endpoint: string, roots: string[]) {
  const matches: Match[] = [];
  const files: string[] = [];

  for (const root of roots) {
    const resolvedRoot = path.isAbsolute(root) ? root : path.join(rootDir, root);
    walkFiles(resolvedRoot, files);
  }

  for (const filePath of files) {
    const content = fs.readFileSync(filePath, "utf8");
    if (!content.includes(endpoint)) continue;
    const lines = content.split(/\r?\n/);
    const matchedLines = lines
      .map((line, index) => (line.includes(endpoint) ? index + 1 : null))
      .filter((line): line is number => line !== null);
    if (matchedLines.length) {
      matches.push({ file: filePath, lines: matchedLines });
    }
  }

  if (!matches.length) {
    console.log(`[preflight] Endpoint not found: ${endpoint}`);
    return;
  }

  const rootsWithMatches = new Set<string>();
  for (const match of matches) {
    const rel = normalizePath(path.relative(rootDir, match.file));
    const segments = rel.split("/");
    const rootKey = segments.slice(0, 2).join("/");
    if (rootKey) rootsWithMatches.add(rootKey);
  }

  console.log(`[preflight] Endpoint matches (${matches.length} files):`);
  for (const match of matches) {
    const rel = normalizePath(path.relative(rootDir, match.file));
    console.log(`- ${rel}:${match.lines.join(",")}`);
  }

  if (rootsWithMatches.size > 1) {
    console.warn(
      `[preflight] Endpoint appears in multiple roots: ${Array.from(rootsWithMatches).join(", ")}`
    );
  }
}

function parseArgs(args: string[]): Options {
  const options: Options = {
    envFiles: [...DEFAULT_ENV_FILES],
    schemaPath: DEFAULT_SCHEMA_PATH,
    migrationsDir: DEFAULT_MIGRATIONS_DIR,
    roots: [...DEFAULT_ROOTS]
  };

  const valueFor = (index: number, flag: string): string => {
    const value = args[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Missing value for ${flag}`);
    }
    return value;
  };

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    switch (arg) {
      case "--endpoint":
        options.endpoint = valueFor(i, "--endpoint");
        i += 1;
        break;
      case "--env-file":
        options.envFiles.push(valueFor(i, "--env-file"));
        i += 1;
        break;
      case "--schema":
        options.schemaPath = valueFor(i, "--schema");
        i += 1;
        break;
      case "--migrations":
        options.migrationsDir = valueFor(i, "--migrations");
        i += 1;
        break;
      case "--root":
        options.roots.push(valueFor(i, "--root"));
        i += 1;
        break;
      case "--help":
      case "-h":
        printHelp();
        process.exit(0);
        break;
      default:
        break;
    }
  }

  return options;
}

function printHelp() {
  console.log("Usage: tsx scripts/preflight.ts [options]");
  console.log("Options:");
  console.log("  --endpoint <path>     Endpoint string to scan for duplicates");
  console.log("  --env-file <path>     Extra env file to check (repeatable)");
  console.log("  --schema <path>       Prisma schema path");
  console.log("  --migrations <path>   Prisma migrations dir");
  console.log("  --root <path>         Root to scan for endpoints (repeatable)");
}

function run() {
  const rootDir = process.cwd();
  const options = parseArgs(process.argv.slice(2));

  checkEnvPresence(rootDir, options.envFiles);
  checkPrismaDrift(rootDir, options.schemaPath, options.migrationsDir);

  if (options.endpoint) {
    scanForEndpoint(rootDir, options.endpoint, options.roots);
  } else {
    console.log("[preflight] Endpoint scan skipped (no --endpoint provided).");
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    run();
  } catch (error) {
    console.error(`[preflight] ${(error as Error).message}`);
    process.exit(1);
  }
}
