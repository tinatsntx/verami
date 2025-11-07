import http from "node:http";
import { beforeAll, afterAll, describe, expect, test } from "vitest";
import WebSocket from "ws";
import { createRtcApp } from "../src/app";
import { startSignalingServer } from "../src/signaling";
import { env } from "../src/config/env";
import crypto from "node:crypto";

const server = http.createServer(createRtcApp());
const wss = startSignalingServer(server);
let address: string;

function signToken(payload: Record<string, unknown>) {
  const payloadBuffer = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", env.RTC_SIGNALING_SECRET).update(payloadBuffer).digest("base64url");
  return `${payloadBuffer}.${signature}`;
}

beforeAll(
  () =>
    new Promise<void>((resolve) => {
      server.listen(0, () => {
        const info = server.address();
        if (typeof info === "string" || !info) throw new Error("No server address");
        address = `ws://127.0.0.1:${info.port}/signaling`;
        resolve();
      });
    })
);

afterAll(async () => {
  await new Promise<void>((resolve) => wss.close(() => resolve()));
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("signaling server", () => {
  test("routes signals between participants", async () => {
    const tokenA = signToken({ callId: "call1", userId: "user_a", role: "initiator", exp: Date.now() / 1000 + 60 });
    const tokenB = signToken({ callId: "call1", userId: "user_b", role: "receiver", exp: Date.now() / 1000 + 60 });

    const wsA = new WebSocket(`${address}?token=${tokenA}`);
    const wsB = new WebSocket(`${address}?token=${tokenB}`);

    await Promise.all([
      new Promise<void>((resolve) => wsA.on("open", () => resolve())),
      new Promise<void>((resolve) => wsB.on("open", () => resolve()))
    ]);

    const received = new Promise<any>((resolve) => {
      wsB.on("message", (raw) => resolve(JSON.parse(raw.toString())));
    });

    wsA.send(JSON.stringify({ type: "signal", payload: { candidate: "relay-candidate" } }));

    const message = await received;
    expect(message.type).toBe("signal");
    expect(message.payload.candidate).toBe("relay-candidate");

    wsA.close();
    wsB.close();
  });

  test("rejects invalid token", async () => {
    const ws = new WebSocket(`${address}?token=bad-token`);
    const code = await new Promise<number>((resolve) => {
      ws.on("close", (c) => resolve(c));
    });
    expect(code).toBe(4003);
  });
});
