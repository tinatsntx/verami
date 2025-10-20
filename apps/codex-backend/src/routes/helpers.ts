// file: src/routes/helpers.ts
import type { User } from '@prisma/client';
import type { FeatureFlags, NextStep } from '../types';

export const computeNextStep = (state: User['state']): NextStep => {
  switch (state) {
    case 'VERIFIED_ONBOARDING':
      return 'COMPLETE_INTAKE';
    case 'PENDING_REVIEW':
      return 'AWAIT_REVIEW';
    case 'ACTIVE':
      return 'READY_TO_USE';
    case 'NEEDS_CHANGES':
      return 'FIX_CHANGES';
    default:
      return 'COMPLETE_INTAKE';
  }
};

export const computeFeatureFlags = (state: User['state']): FeatureFlags => ({
  canAccessIntake:
    state === 'VERIFIED_ONBOARDING' ||
    state === 'NEEDS_CHANGES' ||
    state === 'PENDING_REVIEW' ||
    state === 'ACTIVE',
  canUseMessaging: state === 'ACTIVE',
  canSeeDiscovery: state === 'ACTIVE',
  profileStatus: state
});

export const serializeUser = (user: User) => ({
  id: user.id,
  email: user.email,
  emailVerifiedAt: user.emailVerifiedAt,
  phone: user.phone,
  phoneVerifiedAt: user.phoneVerifiedAt,
  state: user.state,
  role: user.role,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt
});
