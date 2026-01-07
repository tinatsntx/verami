// file: src/routes/helpers.ts
import type { Profile, User } from '@prisma/client';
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

export type PublicProfileDTO = {
  userId: string;
  displayName: string | null;
  bio: string | null;
  location: string | null;
  photos: string[];
  educationLevelPublic: Profile['educationLevel'] | null;
  industry: Profile['industry'] | null;
  workStyle: Profile['workStyle'] | null;
};

type PublicProfileInput = Pick<
  Profile,
  "userId" | "displayName" | "bio" | "location" | "photos" | "educationLevel" | "industry" | "workStyle"
>;

export type PrivateProfileDTO = PublicProfileDTO & {
  educationLevel: Profile['educationLevel'] | null;
  financialComfort: Profile['financialComfort'] | null;
  spendingStyle: Profile['spendingStyle'] | null;
  workIntensity: Profile['workIntensity'] | null;
  educationPreferenceStrictness: Profile['educationPreferenceStrictness'] | null;
  lifestylePreferences: Profile['lifestylePreferences'] | null;
};

export const toPublicProfile = (profile: PublicProfileInput | null): PublicProfileDTO | null => {
  if (!profile) return null;
  return {
    userId: profile.userId,
    displayName: profile.displayName ?? null,
    bio: profile.bio ?? null,
    location: profile.location ?? null,
    photos: profile.photos ?? [],
    educationLevelPublic: profile.educationLevel ?? null,
    industry: profile.industry ?? null,
    workStyle: profile.workStyle ?? null
  };
};

export const toPrivateProfile = (profile: Profile | null): PrivateProfileDTO | null => {
  if (!profile) return null;
  const publicProfile = toPublicProfile(profile);
  if (!publicProfile) return null;
  return {
    ...publicProfile,
    educationLevel: profile.educationLevel ?? null,
    financialComfort: profile.financialComfort ?? null,
    spendingStyle: profile.spendingStyle ?? null,
    workIntensity: profile.workIntensity ?? null,
    educationPreferenceStrictness: profile.educationPreferenceStrictness ?? null,
    lifestylePreferences: profile.lifestylePreferences ?? null
  };
};
