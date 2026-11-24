export function getProfilePhotoLimit(tier: 'FREE_CORE' | 'FOUNDING' | 'MEMBER'): number {
  const env = tier === 'FREE_CORE' ? process.env.PROFILE_PHOTO_LIMIT_FREE : tier === 'FOUNDING' ? process.env.PROFILE_PHOTO_LIMIT_FOUNDING : process.env.PROFILE_PHOTO_LIMIT_MEMBER;
  const parsed = Number.parseInt(env?.trim() ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : tier === 'FREE_CORE' ? 3 : tier === 'FOUNDING' ? 6 : 9;
}
