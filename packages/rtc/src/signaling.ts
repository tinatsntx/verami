import type { Server } from "node:http";
import crypto from "node:crypto";
import WebSocket, { WebSocketServer } from "ws";
import pino from "pino";
import { env } from "./config/env";

type TokenPayload = {
  callId: string;
  userId: string;
  role: "initiator" | "receiver";
  exp?: number;
};

type Connection = {
  socket: WebSocket;
  userId: string;
  callId: string;
  role: TokenPayload["role"];
  lastPing: number;
};

const logger = pino({ name: "verami-rtc-signaling" });
const calls = new Map<string, Set<Connection>>();

function verifyToken(token: string): TokenPayload {
  const [payloadPart, signature] = token.split(".");
  if (!payloadPart || !signature) {
    throw new Error("Malformed token");
  }
  const expected = crypto
    .createHmac("sha256", env.RTC_SIGNALING_SECRET)
    .update(payloadPart)
    .digest("base64url");
  if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) {
    throw new Error("Invalid signature");
  }
  const payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf-8")) as TokenPayload;
  if (!payload.callId || !payload.userId || !payload.role) {
    throw new Error("Invalid payload");
  }
  if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) {
    throw new Error("Token expired");
  }
  return payload;
}

function broadcast(callId: string, sender: Connection, message: unknown) {
  const peers = calls.get(callId);
  if (!peers) return;
  const raw = JSON.stringify(message);
  for (const peer of peers) {
    if (peer.socket === sender.socket) continue;
    peer.socket.send(raw);
  }
}

function removeConnection(connection: Connection) {
  const peers = calls.get(connection.callId);
  if (!peers) return;
  peers.delete(connection);
  if (peers.size === 0) {
    calls.delete(connection.callId);
  }
}

export function startSignalingServer(server: Server) {
  const wss = new WebSocketServer({
    server,
    path: "/signaling"
  });

  wss.on("connection", (socket, request) => {
    try {
      const url = new URL(request.url ?? "", `http://${request.headers.host}`);
      const token = url.searchParams.get("token");
      if (!token) {
        socket.close(4001, "token missing");
        return;
      }
      const payload = verifyToken(token);
      const connection: Connection = {
        socket,
        userId: payload.userId,
        callId: payload.callId,
        role: payload.role,
        lastPing: Date.now()
      };
      if (!calls.has(payload.callId)) {
        calls.set(payload.callId, new Set());
      }
      calls.get(payload.callId)!.add(connection);
      logger.info({ callId: payload.callId, userId: payload.userId }, "signaling connection established");
      socket.send(JSON.stringify({ type: "connected", role: payload.role }));

      socket.on("message", (data) => {
        connection.lastPing = Date.now();
        let parsed: any;
        try {
          parsed = JSON.parse(data.toString());
        } catch (error) {
          logger.warn({ error, callId: connection.callId }, "non JSON message");
          return;
        }
        if (parsed?.type === "ping") {
          socket.send(JSON.stringify({ type: "pong" }));
          return;
        }
        if (parsed?.type === "signal") {
          broadcast(connection.callId, connection, {
            type: "signal",
            from: connection.role,
            payload: parsed.payload
          });
          return;
        }
        if (parsed?.type === "end") {
          broadcast(connection.callId, connection, { type: "end", reason: parsed.reason || "ended" });
          socket.close(1000, "call ended");
          return;
        }
      });

      socket.on("close", () => {
        removeConnection(connection);
        logger.info({ callId: connection.callId, userId: connection.userId }, "signaling disconnected");
      });

      socket.on("error", (error) => {
        logger.warn({ error }, "signaling socket error");
      });

      const heartbeat = setInterval(() => {
        if (socket.readyState !== WebSocket.OPEN) {
          clearInterval(heartbeat);
          return;
        }
        socket.ping();
      }, env.HEARTBEAT_INTERVAL_MS).unref();
    } catch (error) {
      logger.warn({ error }, "failed to establish signaling");
      socket.close(4003, "invalid token");
    }
  });

  return wss;
}
