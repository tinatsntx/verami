#!/usr/bin/env node

const path = require("node:path");

const {
  getCommitSha,
  getReleasePaths,
  getToolchainStatus,
  getWorktreeStatus,
  normalizeRepoPath,
  runShellCommand,
  writeJsonFile,
} = require("./shared.cjs");
const { PHASE_LABEL, PHASE_SCHEMA_VERSION, REPO_PROOF_SCHEMA_VERSION } = require("./contract.cjs");

const commandSpecs = ["npm run lint", "npm run typecheck", "npm run test", "npm run build"];

function parseArgs(argv) {
  return {
    json: argv.includes("--json"),
  };
}

function toCommandResult(name, result) {
  return {
    name,
    status: result.status === 0 ? "passed" : "failed",
    output: result.output,
    required: true,
  };
}

function toNotRunCommandResult(name, reason) {
  return {
    name,
    status: "not_run",
    output: reason,
    required: true,
  };
}

function summarizeFailures(failures) {
  return failures.length ? failures.join(" ") : "ok";
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const recordedAt = new Date().toISOString();
  const commitSha = getCommitSha();
  const requestedReleaseSha = process.env.RELEASE_SIGNOFF_REQUESTED_SHA || null;
  const { repoProofOutputFile } = getReleasePaths();
  const toolchain = getToolchainStatus();
  const worktree = getWorktreeStatus();
  const failures = [...toolchain.failures, ...worktree.failures];
  const warnings = [...toolchain.warnings];
  let commands = [];

  if (failures.length === 0) {
    commands = commandSpecs.map((command) => toCommandResult(command, runShellCommand(command)));
    for (const command of commands) {
      if (command.status !== "passed") {
        failures.push(`Repo-proof command did not pass: ${command.name}.`);
      }
    }
  } else {
    const reason = failures.join(" ");
    commands = commandSpecs.map((command) => toNotRunCommandResult(command, reason));
  }

  if (requestedReleaseSha && requestedReleaseSha !== commitSha) {
    failures.push(`Checked-out commit ${commitSha} does not match requested release SHA ${requestedReleaseSha}.`);
  }

  const artifact = {
    schemaVersion: REPO_PROOF_SCHEMA_VERSION,
    phase: PHASE_LABEL,
    releaseSchemaVersion: PHASE_SCHEMA_VERSION,
    command: "npm run release:repo-proof",
    recordedAt,
    commitSha,
    requestedReleaseSha,
    toolchain: {
      requiredNode: toolchain.requiredNode,
      requiredNpm: toolchain.requiredNpm,
      actualNode: toolchain.actualNode,
      actualNpm: toolchain.actualNpm,
    },
    worktree: {
      clean: worktree.clean,
      dirtyPaths: worktree.dirtyPaths,
      allowedDirtyPaths: worktree.allowedDirtyPaths,
      unauthorizedDirtyPaths: worktree.unauthorizedDirtyPaths,
    },
    commands,
    warnings,
    failures,
    passed: failures.length === 0,
    summary: summarizeFailures(failures),
    artifactPath: normalizeRepoPath(path.relative(process.cwd(), repoProofOutputFile)),
  };

  writeJsonFile(repoProofOutputFile, artifact);

  if (args.json) {
    console.log(JSON.stringify(artifact));
  } else {
    console.log(`[release-repo-proof] ${artifact.passed ? "PASS" : "FAIL"}`);
    console.log(` - commitSha=${artifact.commitSha}`);
    console.log(` - requestedReleaseSha=${artifact.requestedReleaseSha || "n/a"}`);
    console.log(` - toolchain=node ${artifact.toolchain.actualNode || "unknown"} npm ${artifact.toolchain.actualNpm || "unknown"}`);
    console.log(` - artifact=${repoProofOutputFile}`);
    for (const warning of artifact.warnings) {
      console.log(` - warning: ${warning}`);
    }
    for (const failure of artifact.failures) {
      console.log(` - failure: ${failure}`);
    }
    for (const command of artifact.commands) {
      console.log(` - ${command.name}: ${command.status}`);
    }
  }

  if (!artifact.passed) {
    process.exit(1);
  }
}

main();
