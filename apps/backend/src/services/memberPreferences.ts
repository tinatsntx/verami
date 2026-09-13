import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Prisma } from '../prismaClient';
import { prisma } from '../db/prisma';
import { AppError } from '../middleware/errors';
import { intakeDraftSchema, type IntakeSubmitInput } from '../schemas/intake';
import { buildLocationValues } from './intakeValues';
import { mobileEnabled, recordMobileEvent } from './mobileEvents';

export const preferencePaths = {
  relationshipIntent: 'basics.relationshipIntent', relationshipStyles: 'basics.relationshipStyles',
  city: 'location.city', state: 'location.state', postalCode: 'location.postalCode',
  willingToTravelKm: 'location.willingToTravelKm', timezone: 'location.availability.timezone',
  typicalWeek: 'location.availability.typicalWeek', budget: 'location.availability.budget',
  ageMin: 'preferences.ageMin', ageMax: 'preferences.ageMax', values: 'preferences.values', interests: 'preferences.interests',
  politicsConsent: 'preferences.politicsConsent', politicalLeaning: 'preferences.politicalLeaning',
  politicalImportance: 'preferences.politicalImportance', politicalOpenness: 'preferences.politicalOpenness',
  smoking: 'dealbreakers.lifestyle.smoking', drinking: 'dealbreakers.lifestyle.drinking', wantsKids: 'dealbreakers.lifestyle.wantsKids',
  mustNot: 'dealbreakers.mustNot', safety: 'dealbreakers.safety',
} as const;
type Key = keyof typeof preferencePaths;
type Settings = Record<Key, unknown>;
export const record = (v: unknown): Record<string, any> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, any> : {};
const at = (v: unknown, path: string): unknown => path.split('.').reduce((a, k) => record(a)[k], v);
function set(v: Record<string, any>, path: string, value: unknown) {
  const keys = path.split('.'); let node = v;
  for (const key of keys.slice(0, -1)) node = node[key] = { ...record(node[key]) };
  if (value === null) delete node[keys.at(-1)!]; else node[keys.at(-1)!] = value;
}
const mapPaths: Record<Key, string> = {
  relationshipIntent: 'relationship_intent', relationshipStyles: 'relationship_styles', city: 'city', state: 'state', postalCode: 'postal_code',
  willingToTravelKm: 'distance_km', timezone: 'timezone', typicalWeek: 'availability', budget: 'budget', ageMin: 'age_min', ageMax: 'age_max',
  values: 'values', interests: 'interests', politicsConsent: 'politics_consent', politicalLeaning: 'politics.leaning',
  politicalImportance: 'politics.importance', politicalOpenness: 'politics.openness', smoking: 'dealbreakers.lifestyle.smoking',
  drinking: 'dealbreakers.lifestyle.drinking', wantsKids: 'dealbreakers.family.wants_kids', mustNot: 'dealbreakers.must_not', safety: 'dealbreakers.safety',
};
const arrays = new Set<Key>(['relationshipStyles', 'typicalWeek', 'values', 'interests', 'mustNot', 'safety']);
export function projectPreferences(user: { valuesMap: { map: unknown } | null; preferences: { ageMin: number | null; ageMax: number | null; maxDistanceKm: number | null; dealbreakers: unknown } | null; intakeDraft: { payload: unknown } | null }) {
  const settings = {} as Settings;
  for (const key of Object.keys(preferencePaths) as Key[]) {
    let value = at(user.valuesMap?.map, mapPaths[key]);
    if (user.preferences && key === 'ageMin') value = user.preferences.ageMin;
    if (user.preferences && key === 'ageMax') value = user.preferences.ageMax;
    if (user.preferences && key === 'willingToTravelKm') value = user.preferences.maxDistanceKm;
    if (value === undefined && preferencePaths[key].startsWith('dealbreakers.')) value = at(user.preferences?.dealbreakers, preferencePaths[key].slice('dealbreakers.'.length));
    if (value === undefined) value = at(user.intakeDraft?.payload, preferencePaths[key]);
    settings[key] = value ?? (arrays.has(key) ? [] : key === 'politicsConsent' ? false : null);
  }
  if (!settings.politicsConsent) for (const key of ['politicalLeaning', 'politicalImportance', 'politicalOpenness'] as Key[]) settings[key] = null;
  return { settings, revision: createHash('sha256').update(JSON.stringify(settings)).digest('hex') };
}
export async function lockMemberSettings(tx: Prisma.TransactionClient, userId: string) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE`;
  if (!rows.length) throw new AppError(401, 'UNAUTHORIZED');
}
const include = { valuesMap: true, preferences: true, intakeDraft: true } as const;
export async function readMemberPreferences(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, include });
  if (!user) throw new AppError(401, 'UNAUTHORIZED');
  if (!user.intakeComplete) throw new AppError(409, 'INTAKE_REQUIRED', 'Finish your beginning before editing preferences.');
  return projectPreferences(user);
}
const patchSchema = z.object({ revision: z.string().regex(/^[a-f0-9]{64}$/), changes: z.record(z.unknown()).refine(v => Object.keys(v).length > 0 && Object.keys(v).every(k => Object.hasOwn(preferencePaths, k))) }).strict();
export async function updateMemberPreferences(userId: string, input: unknown) {
  const parsed = patchSchema.safeParse(input);
  if (!parsed.success) throw new AppError(400, 'INVALID_PREFERENCES', 'Please check your preferences and try again.');
  return prisma.$transaction(async tx => {
    await lockMemberSettings(tx, userId);
    const user = await tx.user.findUniqueOrThrow({ where: { id: userId }, include });
    if (!user.intakeComplete) throw new AppError(409, 'INTAKE_REQUIRED', 'Finish your beginning before editing preferences.');
    const current = projectPreferences(user), { changes, revision } = parsed.data;
    const next = { ...current.settings, ...changes } as Settings;
    if (!next.politicsConsent) for (const key of ['politicalLeaning', 'politicalImportance', 'politicalOpenness'] as Key[]) next[key] = null;
    const edited: Record<string, any> = { account: {}, basics: {}, location: {}, preferences: {}, dealbreakers: {}, media: {}, review: {} };
    for (const key of Object.keys(preferencePaths) as Key[]) set(edited, preferencePaths[key], next[key]);
    const validated = intakeDraftSchema.safeParse(edited);
    const invalidAge = typeof next.ageMin === 'number' && typeof next.ageMax === 'number' && next.ageMin > next.ageMax;
    let invalidTimezone = false;
    if (next.timezone !== null) { try { new Intl.DateTimeFormat('en', { timeZone: String(next.timezone) }); } catch { invalidTimezone = true; } }
    if (!validated.success || invalidAge || invalidTimezone) throw new AppError(400, 'INVALID_PREFERENCES', invalidAge ? 'The youngest preferred age must not exceed the oldest.' : invalidTimezone ? 'Choose a valid time zone.' : 'Please check your preference values.');
    const normalized = buildLocationValues(validated.data as IntakeSubmitInput);
    const candidate = projectPreferences({ valuesMap: { map: normalized }, preferences: { ageMin: next.ageMin as number | null, ageMax: next.ageMax as number | null, maxDistanceKm: next.willingToTravelKm as number | null, dealbreakers: validated.data.dealbreakers }, intakeDraft: { payload: validated.data } });
    const same = Object.keys(changes).every(key => JSON.stringify(current.settings[key as Key]) === JSON.stringify(candidate.settings[key as Key]));
    if (revision !== current.revision && !same) throw new AppError(409, 'PREFERENCES_CHANGED', 'Your preferences changed on another device. Review the latest version before saving.');
    if (same) return current;
    const map = { ...record(user.valuesMap?.map) };
    const payload = structuredClone(record(user.intakeDraft?.payload));
    const changedKeys = new Set(Object.keys(changes) as Key[]);
    if (!next.politicsConsent) for (const key of ['politicsConsent', 'politicalLeaning', 'politicalImportance', 'politicalOpenness'] as Key[]) changedKeys.add(key);
    for (const key of changedKeys) {
      const value = at(normalized, mapPaths[key]) ?? null;
      // Keep explicit nulls in the map so older draft values cannot reappear.
      const parts = mapPaths[key].split('.'); let node = map;
      for (const part of parts.slice(0, -1)) node = node[part] = { ...record(node[part]) };
      node[parts.at(-1)!] = value;
      set(payload, preferencePaths[key], at(validated.data, preferencePaths[key]) ?? null);
    }
    if (!next.politicsConsent) map.politics = null;
    for (const [key, rawKey] of [['timezone', 'timezone'], ['typicalWeek', 'typicalWeek'], ['budget', 'budget']] as const) {
      if (key in changes) map.availability_raw = { ...record(map.availability_raw), [rawKey]: next[key] };
    }
    if ('city' in changes || 'state' in changes || 'postalCode' in changes) { map.coordinates = null; set(payload, 'location.coordinates', null); }
    await tx.valuesMap.upsert({ where: { userId }, create: { userId, map: map as Prisma.InputJsonValue }, update: { map: map as Prisma.InputJsonValue } });
    const dealbreakers = structuredClone(record(user.preferences?.dealbreakers));
    for (const key of changedKeys) if (preferencePaths[key].startsWith('dealbreakers.')) set(dealbreakers, preferencePaths[key].slice('dealbreakers.'.length), at(validated.data, preferencePaths[key]) ?? null);
    const preferenceData = { ageMin: next.ageMin as number | null, ageMax: next.ageMax as number | null, maxDistanceKm: next.willingToTravelKm as number | null, dealbreakers: dealbreakers as Prisma.InputJsonValue };
    await tx.preferences.upsert({ where: { userId }, create: { userId, ...preferenceData }, update: preferenceData });
    if (user.intakeDraft) await tx.intakeDraft.update({ where: { userId }, data: { payload: payload as Prisma.InputJsonValue } });
    await tx.matchSlate.deleteMany({ where: { userId } });
    const audit = await tx.adminAudit.create({ data: { actor: `member:${userId}`, action: 'member.preferences.saved', entityType: 'user', entityId: userId, after: { fields: [...changedKeys] } } });
    if (mobileEnabled()) await recordMobileEvent(tx, { userId, kind: 'sync', dedupeKey: `preferences:${audit.id}` });
    return projectPreferences(await tx.user.findUniqueOrThrow({ where: { id: userId }, include }));
  });
}
