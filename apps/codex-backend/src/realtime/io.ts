// file: src/realtime/io.ts
import http from 'http';
import { Server } from 'socket.io';
import { verifyAccessToken } from '../lib/jwt';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';
import type { SocketEventPayloads } from '../types';
import { logger } from '../lib/logger';

type TypedServer = Server<
  SocketEventPayloads,
  SocketEventPayloads,
  Record<string, never>,
  { userId: string }
>;

let io: TypedServer | undefined;

const parseCookies = (cookieHeader?: string) => {
  if (!cookieHeader) return {};
  return cookieHeader.split(';').reduce<Record<string, string>>((acc, part) => {
    const [key, ...rest] = part.trim().split('=');
    acc[key] = decodeURIComponent(rest.join('='));
    return acc;
  }, {});
};

export const initRealtime = (server: http.Server) => {
  io = new Server(server, {
    cors: {
      origin: env.FRONTEND_URL,
      methods: ['GET', 'POST'],
      credentials: true
    }
  }) as TypedServer;

  io.use(async (socket, next) => {
    try {
      const authToken = socket.handshake.auth?.token as string | undefined;
      const queryToken = socket.handshake.query?.token as string | undefined;
      const cookies = parseCookies(socket.handshake.headers.cookie);
      const token = authToken ?? queryToken ?? cookies['access_token'];
      if (!token) {
        return next(new Error('Unauthorized'));
      }
      const decoded = verifyAccessToken(token);
      const user = await prisma.user.findUnique({
        where: { id: decoded.sub }
      });
      if (!user || user.state === 'SUSPENDED') {
        return next(new Error('Unauthorized'));
      }
      socket.data.userId = user.id;
      return next();
    } catch (error) {
      return next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const { userId } = socket.data;
    socket.join(`user:${userId}`);
    logger.debug('Socket connected', { userId, socketId: socket.id });
    socket.on('disconnect', () => {
      logger.debug('Socket disconnected', { userId, socketId: socket.id });
    });
  });

  return io;
};

export const getRealtime = () => {
  if (!io) {
    throw new Error('Realtime server not initialized');
  }
  return io;
};

export const emitToUser = <Event extends keyof SocketEventPayloads>(
  userId: string,
  event: Event,
  payload: SocketEventPayloads[Event]
) => {
  const channel = getRealtime().to(`user:${userId}`) as any;
  channel.emit(event, payload);
};
