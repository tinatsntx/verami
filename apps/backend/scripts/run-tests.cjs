const { spawnSync } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");
const { URL } = require("node:url");

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function canConnect(host, port, timeoutMs) {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port });
    let settled = false;

    const finish = (result) => {
      if (settled) {
        return;
      }
      settled = true;
      socket.destroy();
      resolve(result);
    };

    socket.setTimeout(timeoutMs);
    socket.on("connect", () => finish(true));
    socket.on("timeout", () => finish(false));
    socket.on("error", () => finish(false));
  });
}

async function checkDatabase(env) {
  const requireDb = env.CI === "true" || env.REQUIRE_DB === "1";
  const dbUrl = env.DATABASE_URL;

  if (!dbUrl) {
    if (requireDb) {
      console.error("DATABASE_URL is required for backend tests in CI.");
      process.exit(1);
    }
    env.SKIP_DB_TESTS = "1";
    return;
  }

  let host = "127.0.0.1";
  let port = 5432;
  try {
    const parsed = new URL(dbUrl);
    host = parsed.hostname || host;
    port = Number(parsed.port || port);
  } catch (error) {
    if (requireDb) {
      console.error("DATABASE_URL is invalid; cannot parse host/port.");
      process.exit(1);
    }
    env.SKIP_DB_TESTS = "1";
    return;
  }

  const retries = Number(env.TEST_DB_CONNECT_RETRIES ?? 5);
  const delayMs = Number(env.TEST_DB_CONNECT_DELAY_MS ?? 500);

  let connected = false;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    connected = await canConnect(host, port, 1000);
    if (connected) {
      break;
    }
    await sleep(delayMs);
  }

  if (!connected) {
    if (requireDb) {
      console.error(`Database not reachable at ${host}:${port}.`);
      process.exit(1);
    }
    env.SKIP_DB_TESTS = "1";
  }
}

async function main() {
  const env = { ...process.env };
  env.NODE_ENV = "test";
  env.SKIP_LAUNCH_GATE = "1";
  await checkDatabase(env);

  const binSuffix = process.platform === "win32" ? ".cmd" : "";
  const vitestBin = path.resolve(__dirname, `../../../node_modules/.bin/vitest${binSuffix}`);
  const result = spawnSync(vitestBin, ["run", ...process.argv.slice(2)], {
    stdio: "inherit",
    env,
    shell: process.platform === "win32",
  });

  if (result.error) {
    console.error(result.error);
  }

  process.exit(result.status ?? 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
