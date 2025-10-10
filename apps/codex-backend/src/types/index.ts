// file: src/types/index.ts
import type { User, UserState, UserRole, NotificationType, MatchStatus } from '@prisma/client';

export type AppUser = User;

export type NextStep = 'COMPLETE_INTAKE' | 'AWAIT_REVIEW' | 'READY_TO_USE' | 'FIX_CHANGES';

export type FeatureFlags = {
  canAccessIntake: boolean;
  canUseMessaging: boolean;
  canSeeDiscovery: boolean;
  profileStatus: UserState;
};

export type SocketEventPayloads = {
  'notifications:new': {
    type: NotificationType;
    payload: Record<string, unknown>;
  };
  'messages:new': {
    conversationId: string;
    message: {
      id: string;
      senderId: string;
      body: string;
      createdAt: string;
    };
  };
  'matches:new': {
    matchId: string;
    otherUser: {
      id: string;
      displayName?: string | null;
    };
    status: MatchStatus;
  };
};

declare module 'express-serve-static-core' {
  interface Request {
    user?: AppUser;
    sessionId?: string;
  }
}
