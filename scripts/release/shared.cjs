const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const cwd = process.cwd();
const phaseDate = new Date().toISOString().slice(0, 10);

function readString(value) {
  return typeof value === "string" && value.trim().length ? value.trim() : null;
}

function readTextFileIfExists(filePath) {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  const value = fs.readFileSync(filePath, "utf8").trim();
  return value.length ? value : null;
}

function readPackageJson() {
  const packageJsonPath = path.join(cwd, "package.json");
  if (!fs.existsSync(packageJsonPath)) {
    return {};
  }
  return JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));
}

function parseMajorVersion(value) {
  if (!value) {
    return null;
  }
  const match = String(value).match(/(\d+)/);
  return match ? Number.parseInt(match[1], 10) : null;
}

function getActualNpmVersion() {
  const result =
    process.platform === "win32"
      ? spawnSync("cmd.exe", ["/d", "/s", "/c", "npm --version"], {
          cwd,
          encoding: "utf8",
        })
      : spawnSync("npm", ["--version"], {
          cwd,
          encoding: "utf8",
        });
  return result.status === 0 ? result.stdout.trim() : null;
}

function getToolchainStatus() {
  const packageJson = readPackageJson();
  const requiredNodeText =
    readTextFileIfExists(path.join(cwd, ".nvmrc")) ??
    readTextFileIfExists(path.join(cwd, ".node-version")) ??
    readString(packageJson.engines?.node);
  const requiredNpmText = readString(packageJson.engines?.npm);
  const actualNode = process.version.replace(/^v/, "");
  const actualNpm = getActualNpmVersion();
  const failures = [];
  const warnings = [];

  const requiredNodeMajor = parseMajorVersion(requiredNodeText);
  const requiredNpmMajor = parseMajorVersion(requiredNpmText);
  const actualNodeMajor = parseMajorVersion(actualNode);
  const actualNpmMajor = parseMajorVersion(actualNpm);

  if (requiredNodeMajor != null && actualNodeMajor !== requiredNodeMajor) {
    failures.push(`Unsupported Node.js version ${actualNode}; expected ${requiredNodeText}.`);
  }
  if (requiredNpmMajor != null && actualNpmMajor !== requiredNpmMajor) {
    failures.push(`Unsupported npm version ${actualNpm ?? "unknown"}; expected ${requiredNpmText}.`);
  }
  if (requiredNodeText && actualNodeMajor === requiredNodeMajor && actualNode !== requiredNodeText) {
    warnings.push(`Node.js ${actualNode} is supported but differs from the repo default ${requiredNodeText}.`);
  }

  return {
    requiredNode: requiredNodeText,
    requiredNpm: requiredNpmText,
    actualNode,
    actualNpm,
    failures,
    warnings,
  };
}

function normalizeRepoPath(filePath) {
  return String(filePath ?? "")
    .trim()
    .replace(/^"+|"+$/g, "")
    .replace(/\\/g, "/");
}

function getPhase28Paths() {
  const markdownOutputFile =
    process.env.RELEASE_SIGNOFF_OUTPUT ||
    path.join(cwd, "docs", "release-signoff", `${phaseDate}-phase-2-8.md`);
  const jsonOutputFile =
    process.env.RELEASE_SIGNOFF_JSON_OUTPUT ||
    path.join(cwd, "docs", "release-signoff", `${phaseDate}-phase-2-8.json`);
  const repoProofOutputFile =
    process.env.RELEASE_REPO_PROOF_OUTPUT ||
    path.join(cwd, "docs", "release-signoff", `${phaseDate}-phase-2-8-repo-proof.json`);

  return {
    phaseDate,
    markdownOutputFile,
    jsonOutputFile,
    repoProofOutputFile,
  };
}

function runGit(args) {
  return spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 1024 * 1024 * 20,
  });
}

function getCommitSha() {
  const result = runGit(["rev-parse", "HEAD"]);
  return result.status === 0 ? result.stdout.trim() : "unknown";
}

function parseGitStatusEntries(raw) {
  return String(raw)
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(Boolean)
    .map((line) => {
      let filePath = line.slice(3).trim();
      if (filePath.includes(" -> ")) {
        filePath = filePath.split(" -> ").pop() ?? filePath;
      }
      return {
        status: line.slice(0, 2),
        path: normalizeRepoPath(filePath),
      };
    })
    .filter((entry) => entry.path.length);
}

function getAllowedDirtyPaths(extraAllowedPaths = []) {
  const { markdownOutputFile, jsonOutputFile, repoProofOutputFile } = getPhase28Paths();
  return [markdownOutputFile, jsonOutputFile, repoProofOutputFile, ...extraAllowedPaths]
    .filter(Boolean)
    .map((filePath) => normalizeRepoPath(path.relative(cwd, filePath)));
}

function getWorktreeStatus(options = {}) {
  const allowedDirtyPaths = getAllowedDirtyPaths(options.extraAllowedPaths);
  const allowedSet = new Set(allowedDirtyPaths);
  const result = runGit(["status", "--porcelain", "--untracked-files=all"]);

  if (result.status !== 0) {
    const message = readString(result.stderr) ?? readString(result.stdout) ?? "git status failed.";
    return {
      clean: false,
      dirtyPaths: [],
      allowedDirtyPaths,
      unauthorizedDirtyPaths: [],
      failures: [`Could not inspect git worktree: ${message}`],
    };
  }

  const dirtyEntries = parseGitStatusEntries(result.stdout);
  const dirtyPaths = dirtyEntries.map((entry) => entry.path);
  const unauthorizedDirtyPaths = dirtyPaths.filter((filePath) => !allowedSet.has(filePath));

  return {
    clean: unauthorizedDirtyPaths.length === 0,
    dirtyPaths,
    allowedDirtyPaths,
    unauthorizedDirtyPaths,
    failures:
      unauthorizedDirtyPaths.length === 0
        ? []
        : [`Worktree has unapproved changes: ${unauthorizedDirtyPaths.join(", ")}.`],
  };
}

function runShellCommand(command, env = process.env) {
  const result = spawnSync(command, {
    cwd,
    shell: true,
    encoding: "utf8",
    maxBuffer: 1024 * 1024 * 20,
    env,
  });
  return {
    status: result.status ?? 1,
    output: `${result.stdout || ""}${result.stderr || ""}`.trim() || null,
  };
}

function ensureParentDir(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function writeJsonFile(filePath, payload) {
  ensureParentDir(filePath);
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`);
}

function readJsonFileIfExists(filePath) {
  if (!fs.existsSync(filePath)) {
    return null;
  }
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function loadRepoProofRecord() {
  const { repoProofOutputFile } = getPhase28Paths();
  return {
    artifactPath: repoProofOutputFile,
    record: readJsonFileIfExists(repoProofOutputFile),
  };
}

module.exports = {
  cwd,
  getCommitSha,
  getPhase28Paths,
  getToolchainStatus,
  getWorktreeStatus,
  loadRepoProofRecord,
  normalizeRepoPath,
  readString,
  readTextFileIfExists,
  runShellCommand,
  writeJsonFile,
};
