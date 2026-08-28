import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useSearchParams } from 'react-router-dom';

import {
  completeConciergeIntake,
  fetchPreviousConciergeSnapshot,
  sendConciergeReply,
  startConciergeIntake,
  updateConciergeSnapshotIdentity,
} from '../../api/concierge';
import type { ConciergeProfilerAnswer } from '../../api/conciergeProfiler';
import type { IntakeDraft } from '../../schemas/intake';

import { HttpError } from '../../api/http';
import {
  confirmMatchChat,
  fetchIntroDraft,
  fetchMatchChatMessages,
  fetchMatchOpeners,
  fetchMatchSuggestions,
  type IntroDraft,
  type MatchChatMessage,
  type MatchChatState,
  type MatchSuggestion,
  sendMatchChatMessage,
} from '../../api/matches';
import { submitSafetySignalFeedback } from '../../api/safety';
import {
  cancelPlan,
  clearReminder,
  dismissReminder,
  listPlans,
  planAppleUrl,
  planGoogleUrl,
  planIcsUrl,
  reschedulePlan,
  setReminder,
  suggestTimes,
  type PlanEvent,
  type SuggestedTimeOption,
} from '../../api/calendar';
import {
  GENDER_IDENTITY_OPTIONS,
  RELATIONSHIP_STYLE_OPTIONS,
  SEXUAL_ORIENTATION_OPTIONS,
} from '../../constants/identity';
import { useIntakeWizard } from '../../hooks/useIntakeWizard';
import { eligibleStealthQuestions } from '@duet/conversational-profiler';
import {
  UnifiedProfilerPanel,
  type ProfilerCalibrationMemo
} from './components/UnifiedProfilerPanel';
import { JobSolicitationModal } from '../../components/JobSolicitationModal';

type ChatRole = 'user' | 'assistant';

type ChatMessage = {
  id: string;

  role: ChatRole;

  text: string;
};

type ConciergeDirective = 'skip' | 'refine' | 'date_idea';

type ProfilerCalibration = {
  ready: boolean;
  confidence: number;
  questionCount: number;
  summaryLines: string[];
  answers: Array<{
    id: string;
    question: string;
    detail: string;
    kind: 'single' | 'bestworst' | 'triad';
    raw: ConciergeProfilerAnswer;
  }>;
  flowClosed: boolean;
  stopReason: string | null;
  traitInsights: string[];
  traits?: TraitConfidenceMap;
  stealthAsked: number;
};

type ReminderPreset = '30m' | '1h' | '2h' | '1d';

type RescheduleFormValues = {
  day: string;

  window: string;

  vibe: string;

  area: string;

  notes: string;
};

const REMINDER_OPTIONS: Array<{ label: string; value: ReminderPreset }> = [
  { label: '30m', value: '30m' },

  { label: '1h', value: '1h' },

  { label: '2h', value: '2h' },

  { label: '1d', value: '1d' },
];

const REMINDER_PRESET_MINUTES: Record<ReminderPreset, number> = {
  '30m': 30,
  '1h': 60,
  '2h': 120,
  '1d': 1440,
};

const IMPORT_ENV =
  typeof import.meta !== "undefined" && typeof (import.meta as ImportMeta).env !== "undefined"
    ? (import.meta as ImportMeta).env
    : undefined;
const WINDOW_ENV =
  typeof window !== "undefined" && typeof (window as any).__ENV__ !== "undefined"
    ? (window as any).__ENV__
    : undefined;
const PROCESS_ENV = typeof process !== "undefined" && typeof process.env !== "undefined" ? process.env : undefined;
const GENERATIVE_FOLLOWUPS_ENABLED =
  (IMPORT_ENV?.GENERATIVE_FOLLOWUPS_ENABLED === "1") ||
  (IMPORT_ENV?.VITE_GENERATIVE_FOLLOWUPS_ENABLED === "1") ||
  (PROCESS_ENV?.GENERATIVE_FOLLOWUPS_ENABLED === "1") ||
  (PROCESS_ENV?.VITE_GENERATIVE_FOLLOWUPS_ENABLED === "1") ||
  (WINDOW_ENV?.GENERATIVE_FOLLOWUPS_ENABLED === "1") ||
  true;
const MIN_STEALTH =
  Number(
    IMPORT_ENV?.VITE_MIN_STEALTH_QUESTIONS ??
      PROCESS_ENV?.VITE_MIN_STEALTH_QUESTIONS ??
      WINDOW_ENV?.VITE_MIN_STEALTH_QUESTIONS ??
      3
  ) || 3;
const PROFILER_INTRO = "This helps me personalize your first slates. I'll keep it short and practical.";
const CLINICIAN =
  (IMPORT_ENV?.CONCIERGE_THERAPY_TONE === "1") ||
  (PROCESS_ENV?.CONCIERGE_THERAPY_TONE === "1") ||
  (WINDOW_ENV?.CONCIERGE_THERAPY_TONE === "1") ||
  false;

export const ENHANCED_PERSONA =
  (IMPORT_ENV?.CONCIERGE_PERSONA_ENHANCED === "1") ||
  (PROCESS_ENV?.CONCIERGE_PERSONA_ENHANCED === "1") ||
  (WINDOW_ENV?.CONCIERGE_PERSONA_ENHANCED === "1") ||
  true;

export function personaIntro(name?: string) {
  const trimmed = typeof name === "string" ? name.trim() : "";
  const base = trimmed.length ? `Hi ${trimmed}!` : "Hi!";
  if (ENHANCED_PERSONA) {
    return `${base} I'm your AI Matchmaker. I'll use what you've already shared and ask only one or two high-signal questions, then show matches that make sense for both sides.`;
  }
  return `${base} I'm your AI Matchmaker.`;
}

type TraitConfidenceMap = Record<string, { value: unknown; confidence: number }>;

function mirrorAndProbe(userNote: string | undefined, hint: string) {
  if (!CLINICIAN) return hint;
  const trimmed = (userNote ?? "").trim();
  const mirrored = trimmed.length ? `I'm hearing "${trimmed}". ` : "";
  return `${mirrored}${hint} On a 1-5 scale, where 1 is "not me" and 5 is "very me", where do you land?`;
}

function highSignalProbe(traits?: TraitConfidenceMap, insights: string[] = []) {
  const leadingInsight = insights[0]?.trim() ?? "I want to tailor this with you.";
  if ((traits?.conflict_style?.confidence ?? 0) < 0.6) {
    return mirrorAndProbe(
      leadingInsight,
      "When friction happens, do you talk it through, cool off first, or prefer to drop it?"
    );
  }
  if ((traits?.communication_cadence?.confidence ?? 0) < 0.6) {
    return mirrorAndProbe(
      leadingInsight,
      "How often do you like to check in when getting to know someone—daily, a few times a week, or weekends?"
    );
  }
  return mirrorAndProbe(
    leadingInsight,
    "For a first meet, would you choose a walk or coffee, an activity, or dinner?"
  );
}

function pickHighSignalQuestion(insights: string[], traits?: TraitConfidenceMap) {
  return highSignalProbe(traits, insights);
}

type Snapshot = Record<string, unknown>;

type SnapshotValuesMap = {
  intent?: 'long_term' | 'casual' | 'exploring' | null;

  pronouns?: string | null;

  gender_identities?: string[] | null;

  orientation?: string[] | null;

  relationship_styles?: string[] | null;

  dealbreakers?: string[] | null;

  distance_km?: number | null;

  age_range?: {
    min?: number | null;

    max?: number | null;
  } | null;

  lifestyle?: {
    smoking?: 'yes' | 'no' | 'sometimes' | null;

    drinking?: 'yes' | 'no' | 'sometimes' | null;
  } | null;

  family?: {
    wants_kids?: 'yes' | 'no' | 'open' | null;
  } | null;

  faith_values_edge?: string | null;

  availability?: string[] | null;

  budget?: '$' | '$$' | '$$$' | '$$$$' | null;

  safety_prefs?: string[] | null;
};

type SnapshotPreferences = {
  must_haves?: string[] | null;

  nice_to_haves?: string[] | null;
};

type SnapshotPayload = Snapshot & {
  valuesMap?: SnapshotValuesMap | null;

  identity?: {
    pronouns?: string | null;

    genderIdentities?: string[] | null;

    sexualOrientations?: string[] | null;

    relationshipStyles?: string[] | null;
  } | null;

  preferences?: SnapshotPreferences | null;

  notes?: string | null;

  raw?: unknown;
};

type IdentityField = 'genderIdentities' | 'sexualOrientations' | 'relationshipStyles';

const IDENTITY_MAX_ITEMS = 10;

function identityValueKey(value: string) {
  return value.trim().toLowerCase();
}

function toggleIdentityList(list: string[], value: string): string[] {
  const trimmed = value.trim();
  const key = identityValueKey(value);
  const filtered = list.filter((item) => identityValueKey(item) !== key);
  if (filtered.length !== list.length) {
    return filtered;
  }
  if (!trimmed) {
    return filtered;
  }
  if (filtered.length >= IDENTITY_MAX_ITEMS) {
    return filtered;
  }
  return [...filtered, trimmed];
}

function ensureIdentityValue(list: string[], value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed) {
    return list;
  }
  const key = identityValueKey(trimmed);
  if (list.some((item) => identityValueKey(item) === key)) {
    return list;
  }
  if (list.length >= IDENTITY_MAX_ITEMS) {
    return list;
  }
  return [...list, trimmed];
}

function normalizeIdentityArray(values: unknown): string[] {
  if (!Array.isArray(values)) {
    return [];
  }
  const unique = new Map<string, string>();
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const trimmed = value.trim();
    if (!trimmed) continue;
    const key = identityValueKey(trimmed);
    if (unique.has(key)) continue;
    unique.set(key, trimmed);
    if (unique.size >= IDENTITY_MAX_ITEMS) {
      break;
    }
  }
  return Array.from(unique.values());
}

const INTRO_COPY = `Tell us about you and what you want from partnership. Everything you add here feeds the concierge automatically, so when you begin the chat it can skip repeats and focus on any gaps that still need a quick follow-up.`;

const KM_PER_MILE = 1.60934;

type IntakeSummarySource = {
  basics?: {
    pronouns?: string | null;
    genderIdentities?: string[] | null;
    sexualOrientations?: string[] | null;
    relationshipStyles?: string[] | null;
    relationshipIntent?: 'long_term' | 'casual' | 'exploring' | null;
  } | null;

  location?: {
    city?: string | null;

    willingToTravelKm?: number | null;

    availability?: {
      typicalWeek?: string[] | null;

      timezone?: string | null;

      budget?: '$' | '$$' | '$$$' | '$$$$' | null;
    } | null;
  } | null;

  preferences?: {
    ageMin?: number | null;

    ageMax?: number | null;

    values?: string[] | null;

    interests?: string[] | null;
  } | null;

  dealbreakers?: {
    mustNot?: string[] | null;

    lifestyle?: {
      smoking?: 'yes' | 'no' | 'sometimes' | null;

      drinking?: 'yes' | 'no' | 'sometimes' | null;

      wantsKids?: 'yes' | 'no' | 'open' | null;
    } | null;

    safety?: string[] | null;
  } | null;

  review?: {
    notesForMatchmaker?: string | null;
  } | null;
};

function formatList(values: unknown): string | null {
  if (!Array.isArray(values)) return null;

  const filtered = values

    .map((value) => (typeof value === 'string' ? value.trim() : ''))

    .filter((value) => value.length);

  return filtered.length ? filtered.join(', ') : null;
}

function formatIntent(intent: 'long_term' | 'casual' | 'exploring' | null | undefined) {
  switch (intent) {
    case 'long_term':
      return 'Serious, long-term partnership';

    case 'casual':
      return 'Casual connection';

    case 'exploring':
      return 'Open to exploring';

    default:
      return null;
  }
}

function formatLifestyleState(value: 'yes' | 'no' | 'sometimes' | null | undefined) {
  switch (value) {
    case 'yes':
      return 'yes';

    case 'no':
      return 'no';

    case 'sometimes':
      return 'sometimes';

    default:
      return null;
  }
}

function formatWantsKids(value: 'yes' | 'no' | 'open' | null | undefined) {
  switch (value) {
    case 'yes':
      return 'wants kids';

    case 'no':
      return 'does not want kids';

    case 'open':
      return 'open to kids';

    default:
      return null;
  }
}

function formatBudget(value: '$' | '$$' | '$$$' | '$$$$' | null | undefined) {
  switch (value) {
    case '$':
      return '$ (coffee / casual dates)';

    case '$$':
      return '$$ (dinners & experiences)';

    case '$$$':
      return '$$$ (premium evenings)';

    case '$$$$':
      return '$$$$ (luxe outings)';

    default:
      return null;
  }
}

function formatIntakeSummary(source?: IntakeSummarySource | null): string {
  if (!source) return '';

  const lines: string[] = [];
  const addLine = (label: string, value?: string | null) => {
    if (!value) return;
    lines.push(`- ${label}: ${value}`);
  };

  const pronouns =
    typeof source.basics?.pronouns === 'string' && source.basics.pronouns.trim().length
      ? source.basics.pronouns.trim()
      : null;
  addLine('Pronouns', pronouns);

  const genderIdentities = formatList(source.basics?.genderIdentities ?? null);
  addLine('Gender identity', genderIdentities);

  const sexualOrientations = formatList(source.basics?.sexualOrientations ?? null);
  addLine('Orientation', sexualOrientations);

  const relationshipStyles = formatList(source.basics?.relationshipStyles ?? null);
  addLine('Relationship style', relationshipStyles);

  const intent = formatIntent(source.basics?.relationshipIntent ?? null);
  addLine('Relationship intent', intent);

  const city =
    typeof source.location?.city === 'string' && source.location.city.trim().length
      ? source.location.city.trim()
      : null;
  addLine('City', city);

  const distanceKm =
    typeof source.location?.willingToTravelKm === 'number' ? source.location.willingToTravelKm : null;
  if (distanceKm !== null) {
    const miles = Math.round(distanceKm / KM_PER_MILE);
    addLine('Travel radius', `${miles} miles (${distanceKm} km)`);
  }

  const availability = formatList(source.location?.availability?.typicalWeek ?? null);
  addLine('Availability windows', availability);

  const timezone =
    typeof source.location?.availability?.timezone === 'string' &&
    source.location.availability?.timezone.trim().length
      ? source.location.availability.timezone.trim()
      : null;
  addLine('Timezone', timezone);

  const budget = formatBudget(source.location?.availability?.budget ?? null);
  addLine('Typical date spend', budget);

  const ageMin = typeof source.preferences?.ageMin === 'number' ? source.preferences.ageMin : null;
  const ageMax = typeof source.preferences?.ageMax === 'number' ? source.preferences.ageMax : null;
  if (ageMin !== null || ageMax !== null) {
    const parts: string[] = [];
    if (ageMin !== null) parts.push(`min ${ageMin}`);
    if (ageMax !== null) parts.push(`max ${ageMax}`);
    addLine('Partner age preference', parts.join(' / '));
  }

  const values = formatList(source.preferences?.values ?? null);
  addLine('Values focus', values);

  const interests = formatList(source.preferences?.interests ?? null);
  addLine('Interests', interests);

  const mustNot = formatList(source.dealbreakers?.mustNot ?? null);
  addLine('Dealbreakers', mustNot);

  const smokingPreference = source.dealbreakers?.lifestyle?.smoking ?? null;
  const drinkingPreference = source.dealbreakers?.lifestyle?.drinking ?? null;
  const lifestyleParts: string[] = [];
  if (smokingPreference) {
    lifestyleParts.push(
      smokingPreference === 'yes'
        ? 'smokes'
        : smokingPreference === 'no'
        ? 'does not smoke'
        : 'social smoker',
    );
  }
  if (drinkingPreference) {
    lifestyleParts.push(
      drinkingPreference === 'yes'
        ? 'drinks'
        : drinkingPreference === 'no'
        ? 'does not drink'
        : 'social drinker',
    );
  }
  const wantsKids = formatWantsKids(source.dealbreakers?.lifestyle?.wantsKids ?? null);
  if (wantsKids) {
    lifestyleParts.push(wantsKids);
  }
  if (lifestyleParts.length) {
    addLine('Lifestyle', lifestyleParts.join(', '));
  }

  const safetyPrefs = formatList(source.dealbreakers?.safety ?? null);
  addLine('Safety preferences', safetyPrefs);

  const notes =
    typeof source.review?.notesForMatchmaker === 'string' &&
    source.review.notesForMatchmaker.trim().length
      ? source.review.notesForMatchmaker.trim()
      : null;
  addLine('Notes for matchmaker', notes);

  return lines.join('\n');
}

function normalizeEmail(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().toLowerCase();
  return trimmed.length ? trimmed : null;
}

const CONCIERGE_EMAIL_STORAGE_KEY = 'duet:conciergeEmail';

function readStoredConciergeEmail(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(CONCIERGE_EMAIL_STORAGE_KEY);
    return normalizeEmail(raw);
  } catch {
    return null;
  }
}

function persistConciergeEmail(value: string | null) {
  if (typeof window === 'undefined') return;
  try {
    if (value) {
      window.localStorage.setItem(CONCIERGE_EMAIL_STORAGE_KEY, value);
    } else {
      window.localStorage.removeItem(CONCIERGE_EMAIL_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors in non-browser environments
  }
}

function clearStoredConciergeEmail() {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(CONCIERGE_EMAIL_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  try {
    window.sessionStorage.removeItem('duet:lastSubmittedEmail');
  } catch {
    // ignore storage errors
  }
}
function formatUpdatedAt(value: string | null | undefined): string | null {
  if (!value) return null;

  const parsed = new Date(value);

  if (Number.isNaN(parsed.getTime())) return null;

  return parsed.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function cleanString(value: unknown): string | null {
  if (typeof value !== 'string') return null;

  const trimmed = value.trim();

  return trimmed.length ? trimmed : null;
}

function stringList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;

  const items = value

    .map((item) => cleanString(item))

    .filter((item): item is string => Boolean(item));

  return items.length ? items : null;
}

function formatDistance(distanceKm: number | null | undefined): string | null {
  if (typeof distanceKm !== 'number' || Number.isNaN(distanceKm)) return null;

  const miles = Math.round(distanceKm / KM_PER_MILE);

  return `Up to ${miles} miles (${distanceKm} km)`;
}

function formatAgeRange(range: SnapshotValuesMap['age_range']): string | null {
  if (!range) return null;

  const { min, max } = range;

  const parts: string[] = [];

  if (typeof min === 'number') {
    parts.push('Min ' + min);
  }

  if (typeof max === 'number') {
    parts.push('Max ' + max);
  }

  return parts.length ? parts.join(', ') : null;
}

function capitalize(value: string | null): string | null {
  if (!value) return null;

  return value.charAt(0).toUpperCase() + value.slice(1);
}

type FieldValue = string | string[] | null;

function hasContent(value: FieldValue): value is string | string[] {
  if (Array.isArray(value)) {
    return value.length > 0;
  }

  if (typeof value === 'string') {
    return value.trim().length > 0;
  }

  return false;
}

function MessageBubble({ message }: { message: ChatMessage }) {
  const isUser = message.role === 'user';

  return (
    <div
      className={`max-w-[75%] rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-sm ${
        isUser ? 'self-end bg-indigo-600 text-white' : 'self-start bg-slate-100 text-slate-900'
      }`}
    >
      {message.text}
    </div>
  );
}

function SnapshotPreview({
  snapshot,

  updatedAt,

  loading,

  onEditIdentity,

  identityEditing,
}: {
  snapshot: Snapshot;

  updatedAt?: string | null;

  loading?: boolean;

  onEditIdentity?: () => void;

  identityEditing?: boolean;
}) {
  const payload = snapshot as SnapshotPayload;

  const valuesMap = payload.valuesMap ?? null;

  const preferences = payload.preferences ?? null;

  const identity = payload.identity ?? null;

  const notes = cleanString(payload.notes);

  const pronounsValue = cleanString(identity?.pronouns ?? valuesMap?.pronouns ?? null);

  const genderIdentitiesValue = stringList(
    identity?.genderIdentities ?? valuesMap?.gender_identities ?? null,
  );

  const sexualOrientationsValue = stringList(
    identity?.sexualOrientations ?? valuesMap?.orientation ?? null,
  );

  const relationshipStylesValue = stringList(
    identity?.relationshipStyles ?? valuesMap?.relationship_styles ?? null,
  );

  const intent = formatIntent(valuesMap?.intent ?? null);

  const dealbreakers = stringList(valuesMap?.dealbreakers ?? null);

  const safety = stringList(valuesMap?.safety_prefs ?? null);

  const distance = formatDistance(valuesMap?.distance_km ?? null);

  const ageRange = formatAgeRange(valuesMap?.age_range ?? null);

  const availability = stringList(valuesMap?.availability ?? null);

  const budget = formatBudget(valuesMap?.budget ?? null);

  const lifestyleSmoking = formatLifestyleState(valuesMap?.lifestyle?.smoking ?? null);

  const lifestyleDrinking = formatLifestyleState(valuesMap?.lifestyle?.drinking ?? null);

  const lifestyleParts = [
    lifestyleSmoking ? 'Smoking ' + lifestyleSmoking : null,

    lifestyleDrinking ? 'Drinking ' + lifestyleDrinking : null,
  ].filter((item): item is string => Boolean(item));

  const lifestyle = lifestyleParts.length ? lifestyleParts.join(', ') : null;

  const family = capitalize(formatWantsKids(valuesMap?.family?.wants_kids ?? null));

  const faithEdge = cleanString(valuesMap?.faith_values_edge ?? null);

  const mustHaves = stringList(preferences?.must_haves ?? null);

  const niceToHaves = stringList(preferences?.nice_to_haves ?? null);

  const sections = [
    {
      title: 'Identity',

      fields: [
        { label: 'Pronouns', value: pronounsValue },

        { label: 'Gender identity', value: genderIdentitiesValue },

        { label: 'Orientation', value: sexualOrientationsValue },

        { label: 'Relationship style', value: relationshipStylesValue },
      ],
    },

    {
      title: 'Intent & Priorities',

      fields: [
        { label: 'Relationship intent', value: intent },

        { label: 'Deal-breakers', value: dealbreakers },

        { label: 'Must-haves', value: mustHaves },

        { label: 'Nice-to-haves', value: niceToHaves },
      ],
    },

    {
      title: 'Lifestyle & Values',

      fields: [
        { label: 'Lifestyle', value: lifestyle },

        { label: 'Family goals', value: family },

        { label: 'Faith or values edges', value: faithEdge },

        { label: 'Safety preferences', value: safety },
      ],
    },

    {
      title: 'Logistics',

      fields: [
        { label: 'Travel radius', value: distance },

        { label: 'Preferred ages', value: ageRange },

        { label: 'Availability windows', value: availability },

        { label: 'Typical date spend', value: budget },
      ],
    },
  ]
    .map((section) => ({
      ...section,

      fields: section.fields.filter((field) => hasContent(field.value)),
    }))
    .filter((section) => section.fields.length);

  const hasAnyDetails = sections.length > 0 || Boolean(notes);

  const updatedCopy = formatUpdatedAt(updatedAt);

  if (!hasAnyDetails && !loading) {
    return null;
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-semibold text-slate-800">Snapshot</h3>

          {updatedCopy ? (
            <span className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Updated {updatedCopy}
            </span>
          ) : null}
        </div>

        {onEditIdentity ? (
          <button
            type="button"
            className="inline-flex items-center justify-center rounded-md border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-brand-300 hover:text-brand-600 disabled:cursor-not-allowed disabled:opacity-60"
            onClick={onEditIdentity}
            disabled={identityEditing}
          >
            {identityEditing ? 'Editing...' : 'Edit identity'}
          </button>
        ) : null}
      </div>

      <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-700 shadow-sm">
        {loading && !hasAnyDetails ? (
          <div className="animate-pulse rounded-xl border border-slate-200 bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">
            Loading saved snapshot...
          </div>
        ) : (
          <>
            <div className="grid gap-5 md:grid-cols-2">
              {sections.map((section) => (
                <div key={section.title} className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {section.title}
                  </h4>

                  <dl className="space-y-1">
                    {section.fields.map((field) => (
                      <div
                        key={field.label}
                        className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2"
                      >
                        <dt className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                          {field.label}
                        </dt>

                        <dd className="mt-1 text-sm text-slate-700">
                          {Array.isArray(field.value) ? (
                            <ul className="list-disc space-y-1 pl-4">
                              {field.value.map((item) => (
                                <li key={item}>{item}</li>
                              ))}
                            </ul>
                          ) : (
                            field.value
                          )}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ))}
            </div>

            {notes ? (
              <div className="space-y-1 rounded-xl border border-indigo-100 bg-indigo-50 px-4 py-3 text-slate-800">
                <div className="text-xs font-semibold uppercase tracking-wide text-indigo-500">
                  Concierge notes
                </div>

                <p className="text-sm leading-relaxed">{notes}</p>
              </div>
            ) : null}
          </>
        )}

        <details className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500">
          <summary className="cursor-pointer font-medium text-slate-600">
            View raw snapshot JSON
          </summary>

          <pre className="mt-3 max-h-60 overflow-y-auto whitespace-pre-wrap text-[11px] leading-5 text-slate-600">
            {JSON.stringify(snapshot, null, 2)}
          </pre>
        </details>
      </div>
    </div>
  );
}

function IdentityEditor({
  initialPronouns,
  initialGenderIdentities,
  initialSexualOrientations,
  initialRelationshipStyles,
  onSave,
  onCancel,
  saving,
}: {
  initialPronouns: string;
  initialGenderIdentities: string[];
  initialSexualOrientations: string[];
  initialRelationshipStyles: string[];
  onSave: (values: {
    pronouns: string | null;
    genderIdentities: string[];
    sexualOrientations: string[];
    relationshipStyles: string[];
  }) => void;
  onCancel: () => void;
  saving?: boolean;
}) {
  const [pronouns, setPronouns] = useState(initialPronouns);
  const [genderIdentities, setGenderIdentities] = useState(initialGenderIdentities);
  const [sexualOrientations, setSexualOrientations] = useState(initialSexualOrientations);
  const [relationshipStyles, setRelationshipStyles] = useState(initialRelationshipStyles);
  const [customGender, setCustomGender] = useState('');
  const [customOrientation, setCustomOrientation] = useState('');
  const [customRelationshipStyle, setCustomRelationshipStyle] = useState('');

  const toggleSelection = (field: IdentityField, value: string) => {
    if (!value.trim()) return;
    if (field === 'genderIdentities') {
      setGenderIdentities((prev) => toggleIdentityList(prev, value));
    } else if (field === 'sexualOrientations') {
      setSexualOrientations((prev) => toggleIdentityList(prev, value));
    } else {
      setRelationshipStyles((prev) => toggleIdentityList(prev, value));
    }
  };

  const addCustom = (field: IdentityField, value: string, reset: (next: string) => void) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    if (field === 'genderIdentities') {
      setGenderIdentities((prev) => ensureIdentityValue(prev, trimmed));
    } else if (field === 'sexualOrientations') {
      setSexualOrientations((prev) => ensureIdentityValue(prev, trimmed));
    } else {
      setRelationshipStyles((prev) => ensureIdentityValue(prev, trimmed));
    }
    reset('');
  };

  const buildOptionButtons = (field: IdentityField, options: readonly string[]) =>
    options.map((option) => {
      const selected =
        field === 'genderIdentities'
          ? genderIdentities.some((item) => identityValueKey(item) === identityValueKey(option))
          : field === 'sexualOrientations'
          ? sexualOrientations.some((item) => identityValueKey(item) === identityValueKey(option))
          : relationshipStyles.some((item) => identityValueKey(item) === identityValueKey(option));

      return (
        <button
          key={option}
          type="button"
          className={`rounded-full border px-3 py-1 text-sm font-medium transition ${
            selected
              ? 'border-brand-600 bg-brand-50 text-brand-700'
              : 'border-slate-300 bg-white text-slate-700 hover:border-brand-300 hover:text-brand-600'
          }`}
          onClick={() => toggleSelection(field, option)}
          aria-pressed={selected}
        >
          {option}
        </button>
      );
    });

  const disableSave =
    !genderIdentities.length || !sexualOrientations.length || !relationshipStyles.length || saving;

  return (
    <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-700 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h4 className="text-base font-semibold text-slate-900">Edit identity details</h4>
        <button
          type="button"
          className="text-xs font-semibold text-slate-500 hover:text-slate-700"
          onClick={onCancel}
          disabled={saving}
        >
          Cancel
        </button>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-2">
          <label htmlFor="identity-editor-pronouns" className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Pronouns
          </label>
          <input
            id="identity-editor-pronouns"
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
            value={pronouns}
            onChange={(event) => setPronouns(event.target.value)}
          />
          <p className="text-xs text-slate-500">Leave blank if you prefer not to share.</p>
        </div>
        <div className="space-y-2">
          <span className="text-xs font-medium uppercase tracking-wide text-slate-500">Gender identity</span>
          <div className="flex flex-wrap gap-2">{buildOptionButtons('genderIdentities', GENDER_IDENTITY_OPTIONS)}</div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="min-w-[160px] flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
              value={customGender}
              onChange={(event) => setCustomGender(event.target.value)}
              placeholder="Add another term"
            />
            <button
              type="button"
              className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-60"
              onClick={() => addCustom('genderIdentities', customGender, setCustomGender)}
              disabled={!customGender.trim() || saving}
            >
              Add
            </button>
          </div>
        </div>
        <div className="space-y-2">
          <span className="text-xs font-medium uppercase tracking-wide text-slate-500">Sexual orientation</span>
          <div className="flex flex-wrap gap-2">{buildOptionButtons('sexualOrientations', SEXUAL_ORIENTATION_OPTIONS)}</div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="min-w-[160px] flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
              value={customOrientation}
              onChange={(event) => setCustomOrientation(event.target.value)}
              placeholder="Add another term"
            />
            <button
              type="button"
              className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-60"
              onClick={() => addCustom('sexualOrientations', customOrientation, setCustomOrientation)}
              disabled={!customOrientation.trim() || saving}
            >
              Add
            </button>
          </div>
        </div>
        <div className="space-y-2">
          <span className="text-xs font-medium uppercase tracking-wide text-slate-500">Relationship style</span>
          <div className="flex flex-wrap gap-2">{buildOptionButtons('relationshipStyles', RELATIONSHIP_STYLE_OPTIONS)}</div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              className="min-w-[160px] flex-1 rounded-md border border-slate-300 px-3 py-1.5 text-sm shadow-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-200"
              value={customRelationshipStyle}
              onChange={(event) => setCustomRelationshipStyle(event.target.value)}
              placeholder="Add another term"
            />
            <button
              type="button"
              className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-60"
              onClick={() => addCustom('relationshipStyles', customRelationshipStyle, setCustomRelationshipStyle)}
              disabled={!customRelationshipStyle.trim() || saving}
            >
              Add
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        <button
          type="button"
          className="rounded-md bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
          onClick={() =>
            onSave({
              pronouns: pronouns.trim() ? pronouns.trim() : null,
              genderIdentities,
              sexualOrientations,
              relationshipStyles,
            })
          }
          disabled={disableSave}
        >
          {saving ? 'Saving...' : 'Save changes'}
        </button>
      </div>
    </div>
  );
}


export function ConciergeChatPage() {
  const [name, setName] = useState('');

  const [messages, setMessages] = useState<ChatMessage[]>([]);

  const [sessionId, setSessionId] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);

  const [input, setInput] = useState('');

  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);

  const [persistedSnapshot, setPersistedSnapshot] = useState<Snapshot | null>(null);

  const [snapshotUpdatedAt, setSnapshotUpdatedAt] = useState<string | null>(null);

  const [snapshotLoading, setSnapshotLoading] = useState(false);

  const [identityEditorOpen, setIdentityEditorOpen] = useState(false);
  const [identitySaving, setIdentitySaving] = useState(false);

  const [storedSummary, setStoredSummary] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [emailInput, setEmailInput] = useState(() => readStoredConciergeEmail() ?? '');
  const [notice, setNotice] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<MatchSuggestion[]>([]);
  const [openersById, setOpenersById] = useState<Record<string, string[]>>({});
  const [introDraftsById, setIntroDraftsById] = useState<Record<string, IntroDraft>>({});
  const [matchesBusy, setMatchesBusy] = useState(false);
  const [matchesError, setMatchesError] = useState<string | null>(null);
  const [profilerCalibration, setProfilerCalibration] = useState<ProfilerCalibration | null>(null);
  const [profilerOverride, setProfilerOverride] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [searchParams] = useSearchParams();
  const [openersLoadingId, setOpenersLoadingId] = useState<string | null>(null);
  const [introLoadingId, setIntroLoadingId] = useState<string | null>(null);
  const [dateIdeaLoadingId, setDateIdeaLoadingId] = useState<string | null>(null);
  const [chatMessagesById, setChatMessagesById] = useState<Record<string, MatchChatMessage[]>>({});
  const [chatLoadedById, setChatLoadedById] = useState<Record<string, boolean>>({});
  const [chatInputById, setChatInputById] = useState<Record<string, string>>({});
  const [chatLoadingId, setChatLoadingId] = useState<string | null>(null);
  const [chatBusyId, setChatBusyId] = useState<string | null>(null);
  const [chatSendBusyId, setChatSendBusyId] = useState<string | null>(null);
  const [chatErrorById, setChatErrorById] = useState<Record<string, string | null>>({});
  const [guardrailOpen, setGuardrailOpen] = useState(false);
  const [guardrailSignalId, setGuardrailSignalId] = useState<string | null>(null);
  const [guardrailMessage, setGuardrailMessage] = useState<string | null>(null);
  const [guardrailBusy, setGuardrailBusy] = useState(false);
  const [plans, setPlans] = useState<PlanEvent[]>([]);
  const [plansLoading, setPlansLoading] = useState(false);
  const [plansError, setPlansError] = useState<string | null>(null);
  const [cancelBusyId, setCancelBusyId] = useState<string | null>(null);
  const [reminderBusyId, setReminderBusyId] = useState<string | null>(null);
  const calibrationReminderSentRef = useRef(false);
  const generativePromptedRef = useRef(false);

  const handleCalibrationUpdate = useCallback((memo: ProfilerCalibrationMemo | null) => {
    if (!memo) {
      setProfilerCalibration(null);
      setProfilerOverride(false);
      generativePromptedRef.current = false;
      return;
    }
    setProfilerCalibration({
      ready: memo.ready,
      confidence: memo.confidence,
      questionCount: memo.questionCount,
      summaryLines: memo.summaryLines,
      answers: memo.answers.map((answer) => ({ ...answer, raw: { ...answer.raw } })),
      flowClosed: memo.flowClosed,
      stopReason: memo.stopReason ?? null,
      traitInsights: memo.traitInsights ?? [],
      traits: memo.traits,
      stealthAsked: memo.stealthAsked ?? 0
    });
  }, []);
  const [rescheduleBusyId, setRescheduleBusyId] = useState<string | null>(null);
  const [suggestBusyId, setSuggestBusyId] = useState<string | null>(null);
  const [rescheduleOpen, setRescheduleOpen] = useState<Record<string, boolean>>({});
  const [rescheduleValues, setRescheduleValues] = useState<Record<string, RescheduleFormValues>>(
    {},
  );
  const [yourWindowsById, setYourWindowsById] = useState<Record<string, string>>({});
  const [theirWindowsById, setTheirWindowsById] = useState<Record<string, string>>({});
  const [timeSuggestionsById, setTimeSuggestionsById] = useState<
    Record<string, SuggestedTimeOption[]>
  >({});
  const [quickAction, setQuickAction] = useState<ConciergeDirective | null>(null);
  const [quickContext, setQuickContext] = useState('');
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const preloadedEmailRef = useRef<string | null>(null);
  const plansEmailRef = useRef<string | null>(null);
  const emailEditedRef = useRef(false);
  const autoLaunchAttemptedRef = useRef(false);
  const resetMatches = useCallback(() => {
    setSuggestions([]);
    setOpenersById({});
    setIntroDraftsById({});
    setMatchesError(null);
    setOpenersLoadingId(null);
    setIntroLoadingId(null);
    setDateIdeaLoadingId(null);
    setChatMessagesById({});
    setChatLoadedById({});
    setChatInputById({});
    setChatErrorById({});
    setChatLoadingId(null);
    setChatBusyId(null);
    setChatSendBusyId(null);
  }, []);

  const setSuggestionChat = useCallback(
    (
      suggestionId: string,
      builder: (previous: MatchChatState | null) => MatchChatState | null,
    ) => {
      setSuggestions((prev) =>
        prev.map((item) =>
          item.id === suggestionId ? { ...item, chat: builder(item.chat ?? null) } : item,
        ),
      );
    },
    [],
  );

  const refreshPlansForEmail = useCallback(async (emailValue?: string | null) => {
    const normalized = normalizeEmail(emailValue ?? null);
    plansEmailRef.current = normalized;
    if (!normalized) {
      setPlans([]);
      setPlansError(null);
      setPlansLoading(false);
      return;
    }
    setPlansLoading(true);
    setPlansError(null);
    try {
      const events = await listPlans(normalized);
      if (plansEmailRef.current !== normalized) {
        return;
      }
      setPlans(events);
    } catch (err) {
      console.error('load concierge plans error:', err);
      if (plansEmailRef.current === normalized) {
        setPlansError('Could not load your plans. Try refreshing.');
      }
    } finally {
      if (plansEmailRef.current === normalized) {
        setPlansLoading(false);
      }
    }
  }, []);

  const { draft, submitResult, updateDraft, saveDraft } = useIntakeWizard();

  const intakeSummary = useMemo(
    () => formatIntakeSummary(submitResult?.submission ?? draft),
    [submitResult?.submission, draft],
  );
  const wizardEmail = useMemo(() => {
    const submittedEmail = normalizeEmail(submitResult?.submission?.account?.email);
    if (submittedEmail) {
      return submittedEmail;
    }
    return normalizeEmail(draft.account.email);
  }, [submitResult?.submission?.account?.email, draft.account.email]);

  useEffect(() => {
    if (!emailInput && wizardEmail) {
      setEmailInput(wizardEmail);
    }
  }, [wizardEmail, emailInput]);

  const activeEmail = useMemo(() => {
    const manual = normalizeEmail(emailInput);
    if (manual) {
      return manual;
    }
    return wizardEmail;
  }, [emailInput, wizardEmail]);

  const autoLaunchRequested = useMemo(() => {
    const flag = (searchParams.get('autostart') ?? '').trim().toLowerCase();
    return flag === '1' || flag === 'true' || flag === 'yes';
  }, [searchParams]);

  const autoLaunchOverrideRequested = useMemo(() => {
    const flag = (searchParams.get('override') ?? '').trim().toLowerCase();
    return flag === '1' || flag === 'true' || flag === 'yes';
  }, [searchParams]);

  useEffect(() => {
    persistConciergeEmail(activeEmail ?? null);
  }, [activeEmail]);

  useEffect(() => {
    if (!autoLaunchOverrideRequested) {
      return;
    }
    if (profilerOverride) {
      return;
    }
    setProfilerOverride(true);
  }, [autoLaunchOverrideRequested, profilerOverride]);

  useEffect(() => {
    const wizardName =
      typeof draft.basics.displayName === 'string' ? draft.basics.displayName.trim() : '';
    if (!wizardName) {
      return;
    }
    if (wizardName !== name.trim()) {
      setName(wizardName);
    }
  }, [draft.basics.displayName, name]);

  useEffect(() => {
    const currentWizardEmail = normalizeEmail(draft.account.email);
    if (activeEmail) {
      if (currentWizardEmail !== activeEmail) {
        updateDraft('account', { email: activeEmail });
      }
    } else if (draft.account.email) {
      updateDraft('account', { email: '' });
    }
  }, [activeEmail, draft.account.email, updateDraft]);

  useEffect(() => {
    const anchor = chatEndRef.current;
    if (!anchor) {
      return;
    }
    anchor.scrollIntoView({
      behavior: busy ? 'instant' : 'smooth',
      block: 'end',
      inline: 'nearest',
    });
  }, [messages, busy]);

  const loadSnapshotForEmail = useCallback(
    async (email: string, { showMessages = false }: { showMessages?: boolean } = {}) => {
      const normalized = normalizeEmail(email);
      if (!normalized) {
        if (showMessages) {
          setNotice('Enter your email so we can look up your saved profile.');
          setMatchesError(null);
        }
        return;
      }

      preloadedEmailRef.current = normalized;
      void refreshPlansForEmail(normalized);
      setIdentityEditorOpen(false);
      setIdentitySaving(false);
      setSnapshotLoading(true);
      setStoredSummary(null);
      setNotice(null);
      setError(null);
      if (!sessionId) {
        setSnapshot(null);
      }
      setPersistedSnapshot(null);
      setSnapshotUpdatedAt(null);
      resetMatches();

      try {
        const data = await fetchPreviousConciergeSnapshot(normalized);
        if (preloadedEmailRef.current !== normalized) {
          return;
        }
        const snapshotPayload = (data.snapshot ?? null) as Snapshot | null;
        if (snapshotPayload) {
          setPersistedSnapshot(snapshotPayload);
          setSnapshot((current) => current ?? snapshotPayload);
          if (showMessages) {
            setNotice(
              'Welcome back! Your saved profile is ready. Tap "See Matches" or begin to refresh it.',
            );
          }
        } else if (showMessages) {
          setNotice('No saved profile found. Start a new intake to build one.');
        }
        if (data.intakeSummary) {
          setStoredSummary(data.intakeSummary);
        }
        if (data.updatedAt) {
          setSnapshotUpdatedAt(data.updatedAt);
        }
        if (data.name) {
          setName((prev) => (prev.trim().length ? prev : (data.name ?? prev)));
        }
      } catch (err) {
        if (preloadedEmailRef.current !== normalized) {
          return;
        }
        if (err instanceof HttpError && err.response.status === 404) {
          if (showMessages) {
            setNotice('No saved profile found. Start a new intake to build one.');
          }
        } else {
          console.error('load concierge snapshot error:', err);
          if (showMessages) {
            setError('Could not load your saved profile. Please try again.');
          }
        }
      } finally {
        if (preloadedEmailRef.current === normalized) {
          setSnapshotLoading(false);
        }
      }
    },
    [resetMatches, sessionId, refreshPlansForEmail],
  );

  useEffect(() => {
    if (!activeEmail || sessionId) {
      return;
    }
    if (preloadedEmailRef.current === activeEmail) {
      return;
    }
    if (emailEditedRef.current) {
      return;
    }
    loadSnapshotForEmail(activeEmail).catch((err) => {
      console.error('load concierge snapshot error:', err);
    });
  }, [activeEmail, sessionId, wizardEmail, loadSnapshotForEmail]);

  useEffect(() => {
    if (!activeEmail) {
      return;
    }
    if (emailEditedRef.current) {
      return;
    }
    refreshPlansForEmail(activeEmail);
  }, [activeEmail, wizardEmail, refreshPlansForEmail]);

  const handleEmailInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const nextValue = event.target.value;
      emailEditedRef.current = nextValue.trim().length === 0 ? false : true;
      setEmailInput(nextValue);
      updateDraft('account', { email: nextValue });
    },
    [updateDraft],
  );

  const handleNameChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const nextValue = event.target.value;
      setName(nextValue);
      updateDraft('basics', { displayName: nextValue });
    },
    [updateDraft],
  );

  const handleForgetEmail = useCallback(() => {
    clearStoredConciergeEmail();
    emailEditedRef.current = false;
    setEmailInput('');
    setSessionId(null);
    setMessages([]);
    setSnapshot(null);
    setPersistedSnapshot(null);
    setSnapshotUpdatedAt(null);
    setStoredSummary(null);
    setPlans([]);
    setPlansError(null);
    setNotice('Email cleared. Enter a new address to load a saved profile.');
    setError(null);
    updateDraft('account', { email: '' });
  }, [updateDraft]);

  const checkSavedProfile = async () => {
    const targetEmail = normalizeEmail(emailInput) ?? wizardEmail;
    if (!targetEmail) {
      setNotice('Enter your email so we can look up your saved profile.');
      setMatchesError(null);
      return;
    }
    setEmailInput(targetEmail);
    await loadSnapshotForEmail(targetEmail, { showMessages: true });
  };

  const resetSession = () => {
    setProfilerOverride(false);
    setMessages([]);
    setSessionId(null);
    setSnapshot(persistedSnapshot);
    setInput('');
    resetQuickActionState();
    setError(null);
    setNotice(null);
    resetMatches();
    setIdentityEditorOpen(false);
    setIdentitySaving(false);
  };

  const requireEmailForPlans = () => {
    const normalized = activeEmail;
    if (!normalized) {
      setNotice('Add your email so we can look up your plans.');
      return null;
    }
    return normalized;
  };

  const handleCloseChat = useCallback(() => {
    setChatOpen(false);
  }, []);

  const ensureChatEmail = useCallback(() => {
    if (!activeEmail) {
      setNotice('Add your email so you can chat with a match.');
      setMatchesError(null);
      return null;
    }
    return activeEmail;
  }, [activeEmail]);

  const applyPlanUpdate = (updated: PlanEvent | null) => {
    if (!updated) return;
    setPlans((prev) => {
      const exists = prev.some((plan) => plan.id === updated.id);
      if (!exists) return prev;
      return prev.map((plan) => (plan.id === updated.id ? updated : plan));
    });
    setRescheduleValues((prev) => {
      if (!prev[updated.id]) return prev;
      return {
        ...prev,
        [updated.id]: {
          day: updated.day ?? '',
          window: updated.window ?? '',
          vibe: updated.vibe ?? '',
          area: updated.area ?? '',
          notes: updated.notes ?? '',
        },
      };
    });
  };

  const formatLocalDateTime = (iso?: string | null) => {
    if (!iso) return 'N/A';
    try {
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) return 'N/A';
      return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    } catch {
      return 'N/A';
    }
  };

  const copyToClipboard = async (text: string, successMessage: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setNotice(successMessage);
      } else {
        throw new Error('clipboard unavailable');
      }
    } catch (err) {
      console.error('clipboard error:', err);
      setError('Copy not available in this browser.');
    }
  };

  const openExternalUrl = (url: string) => {
    if (typeof window === 'undefined') {
      console.error('window unavailable for url:', url);
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleRefreshPlans = () => {
    void refreshPlansForEmail(activeEmail);
  };

  const handleCancelPlan = async (plan: PlanEvent) => {
    const email = requireEmailForPlans();
    if (!email) return;
    setCancelBusyId(plan.id);
    try {
      const updated = await cancelPlan(email, plan.id);
      applyPlanUpdate(updated);
      setNotice('Plan canceled.');
    } catch (err) {
      console.error('cancel plan error:', err);
      setError('Could not cancel the plan. Please try again.');
    } finally {
      setCancelBusyId(null);
    }
  };

  const handleReminderPreset = async (plan: PlanEvent, preset: ReminderPreset | null) => {
    const email = requireEmailForPlans();
    if (!email) return;
    setReminderBusyId(plan.id);
    try {
      const updated = preset
        ? await setReminder(email, plan.id, { preset })
        : await clearReminder(email, plan.id);
      applyPlanUpdate(updated);
    } catch (err) {
      console.error('reminder update error:', err);
      setError('Could not update the reminder. Please try again.');
    } finally {
      setReminderBusyId(null);
    }
  };

  const handleDismissReminder = async (plan: PlanEvent) => {
    const email = requireEmailForPlans();
    if (!email) return;
    setReminderBusyId(plan.id);
    try {
      const updated = await dismissReminder(email, plan.id);
      applyPlanUpdate(updated);
      setNotice('Marked as done.');
    } catch (err) {
      console.error('dismiss reminder error:', err);
      setError('Could not mark the reminder as done.');
    } finally {
      setReminderBusyId(null);
    }
  };

  const handleToggleReschedule = (plan: PlanEvent) => {
    setRescheduleOpen((prev) => ({ ...prev, [plan.id]: !prev[plan.id] }));
    setRescheduleValues((prev) => {
      if (prev[plan.id]) return prev;
      return {
        ...prev,
        [plan.id]: {
          day: plan.day ?? '',
          window: plan.window ?? '',
          vibe: plan.vibe ?? '',
          area: plan.area ?? '',
          notes: plan.notes ?? '',
        },
      };
    });
  };

  const handleRescheduleFieldChange = (
    plan: PlanEvent,
    field: keyof RescheduleFormValues,
    value: string,
  ) => {
    setRescheduleValues((prev) => ({
      ...prev,
      [plan.id]: {
        ...(prev[plan.id] ?? {
          day: plan.day ?? '',
          window: plan.window ?? '',
          vibe: plan.vibe ?? '',
          area: plan.area ?? '',
          notes: plan.notes ?? '',
        }),
        [field]: value,
      },
    }));
  };

  const handleApplyReschedule = async (plan: PlanEvent) => {
    const email = requireEmailForPlans();
    if (!email) return;
    const values = rescheduleValues[plan.id] ?? {
      day: plan.day ?? '',
      window: plan.window ?? '',
      vibe: plan.vibe ?? '',
      area: plan.area ?? '',
      notes: plan.notes ?? '',
    };
    setRescheduleBusyId(plan.id);
    try {
      const payload = {
        day: values.day.trim() === '' ? null : values.day.trim(),
        window: values.window.trim() === '' ? null : values.window.trim(),
        vibe: values.vibe.trim() === '' ? null : values.vibe.trim(),
        area: values.area.trim() === '' ? null : values.area.trim(),
        notes: values.notes.trim() === '' ? null : values.notes.trim(),
      };
      const updated = await reschedulePlan(email, plan.id, payload);
      applyPlanUpdate(updated);
      setRescheduleOpen((prev) => ({ ...prev, [plan.id]: false }));
      setNotice('Plan updated.');
    } catch (err) {
      console.error('reschedule error:', err);
      setError('Could not update the plan.');
    } finally {
      setRescheduleBusyId(null);
    }
  };

  const handleSuggestTimes = async (plan: PlanEvent) => {
    const email = requireEmailForPlans();
    if (!email) return;
    setSuggestBusyId(plan.id);
    try {
      const base = {
        day: plan.day,
        window: plan.window,
        vibe: plan.vibe,
        area: plan.area,
        notes: plan.notes,
      };
      const parseWindows = (value?: string) =>
        value
          ? value
              .split(/[;,]+/)
              .map((item) => item.trim())
              .filter(Boolean)
          : [];
      const constraints = {
        yourWindows: parseWindows(yourWindowsById[plan.id]),
        theirWindows: parseWindows(theirWindowsById[plan.id]),
        area: plan.area ?? undefined,
      };
      const suggestions = await suggestTimes(email, plan.withName, base, constraints);
      setTimeSuggestionsById((prev) => ({ ...prev, [plan.id]: suggestions }));
    } catch (err) {
      console.error('suggest times error:', err);
      setError('Could not suggest new times right now.');
    } finally {
      setSuggestBusyId(null);
    }
  };

  const handleApplySuggested = async (plan: PlanEvent, suggestion: SuggestedTimeOption) => {
    const email = requireEmailForPlans();
    if (!email) return;
    setRescheduleBusyId(plan.id);
    try {
      const updated = await reschedulePlan(email, plan.id, {
        day: suggestion.day,
        window: suggestion.window,
        vibe: suggestion.vibe ?? null,
        area: suggestion.area ?? null,
      });
      applyPlanUpdate(updated);
      setNotice('Plan updated to a suggested time.');
    } catch (err) {
      console.error('apply suggestion error:', err);
      setError('Could not apply the suggested time.');
    } finally {
      setRescheduleBusyId(null);
    }
  };

  const handleCopyPlan = (plan: PlanEvent) => {
    const summaryParts = [
      plan.title,
      plan.day ?? '',
      plan.window ?? '',
      [plan.vibe, plan.area].filter(Boolean).join(' - '),
    ]
      .map((part) => (part ?? '').toString().trim())
      .filter((part) => part.length);
    const summary = summaryParts.join(' - ');
    copyToClipboard(summary.length ? summary : plan.title, 'Plan details copied.');
  };

  const handleCopySuggestion = (suggestion: SuggestedTimeOption) => {
    const line =
      `${suggestion.day} - ${suggestion.window} - ${suggestion.vibe ?? ''} - ${suggestion.area ?? ''} - ${suggestion.why}`
        .replace(/\s+/g, ' ')
        .trim();
    copyToClipboard(line, 'Suggestion copied.');
  };

  const handleCopyAllSuggestions = (planId: string) => {
    const list = timeSuggestionsById[planId] ?? [];
    if (!list.length) return;
    const lines = list
      .map((item) =>
        `${item.day} - ${item.window} - ${item.vibe ?? ''} - ${item.area ?? ''} - ${item.why}`
          .replace(/\s+/g, ' ')
          .trim(),
      )
      .join('\n');
    copyToClipboard(lines, 'Suggestions copied.');
  };

  const pushMessage = useCallback((role: ChatRole, text: string) => {
    setMessages((prev) => [...prev, { id: `${Date.now()}-${prev.length}`, role, text }]);
  }, []);

  const stealthAsked = profilerCalibration?.stealthAsked ?? 0;
  const scenarioComplete = stealthAsked >= MIN_STEALTH;
  const isClosed = useMemo(() => {
    if (!profilerCalibration) return false;
    if (!scenarioComplete) return false;
    if (profilerCalibration.flowClosed) return true;
    const traits = profilerCalibration.traits;
    if (!traits) return false;
    const distConf = traits.distance_flex?.confidence ?? 0;
    const smokingConf = traits.smoking?.confidence ?? 0;
    const intentConf = traits.relationship_intent?.confidence ?? 0;
    return distConf >= 0.9 && smokingConf >= 0.9 && intentConf >= 0.9;
  }, [profilerCalibration, scenarioComplete]);

  const flowClosedWithNoQuestions = useMemo(
    () => isClosed && (profilerCalibration?.questionCount ?? 0) === 0,
    [isClosed, profilerCalibration?.questionCount]
  );

  useEffect(() => {
    if (!profilerCalibration) {
      generativePromptedRef.current = false;
      return;
    }
    if (!profilerCalibration.flowClosed || (profilerCalibration.stealthAsked ?? 0) < MIN_STEALTH) {
      generativePromptedRef.current = false;
    }
  }, [profilerCalibration]);

  const buildStealthPrompt = useCallback(
    (traits?: TraitConfidenceMap) => {
      if (!traits) return null;
      const stealth = eligibleStealthQuestions(traits as any);
      if (!stealth.length) return null;
      const question = stealth[0];
      const choiceText = question.options.map((opt) => opt.label).join(', ');
      if (question.id === 'first_meet_style') {
        return `We used your intake (distance, smoking, intent). Quick clarifier: how should a first meet feel right now? ${choiceText}?`;
      }
      if (question.id === 'weekend_tempo') {
        return `We skipped repeats. Which weekend tempo fits you best today: ${choiceText}?`;
      }
      return `Which option sounds most like you: ${choiceText}?`;
    },
    []
  );

  useEffect(() => {
    if (!GENERATIVE_FOLLOWUPS_ENABLED) return;
    if (!isClosed) return;
    if (generativePromptedRef.current) return;
    generativePromptedRef.current = true;
    let prompt: string | null = null;
    if (flowClosedWithNoQuestions) {
      prompt = buildStealthPrompt(profilerCalibration?.traits);
    }
    if (!prompt) {
      prompt = pickHighSignalQuestion(
        profilerCalibration?.traitInsights ?? [],
        profilerCalibration?.traits
      );
    }
    if (prompt) {
      pushMessage("assistant", prompt);
      setChatOpen(true);
    }
  }, [
    isClosed,
    flowClosedWithNoQuestions,
    profilerCalibration?.traitInsights,
    profilerCalibration?.traits,
    pushMessage,
    buildStealthPrompt
  ]);


  const resetQuickActionState = useCallback(() => {
    setQuickAction(null);
    setQuickContext('');
  }, []);

  const buildDirectiveEcho = (directive: ConciergeDirective, contextValue: string) => {
    const guidance = contextValue.trim();
    if (directive === 'skip') {
      return "Let's skip that and move ahead to the next helpful topic.";
    }
    if (directive === 'refine') {
      return guidance.length
        ? 'Could you ask that a different way? ' + guidance
        : 'Could you ask that a different way?';
    }
    return guidance.length
      ? 'Could you suggest a date idea that fits ' + guidance + '?'
      : "Could you suggest a date idea based on what I've shared?";
  };

  const sendDirective = async (directive: ConciergeDirective, rawContext?: string) => {
    if (busy) return;
    if (!sessionId) {
      setNotice('Start the concierge to use quick actions.');
      return;
    }
    const trimmedContext = (rawContext ?? '').trim();
    pushMessage('user', buildDirectiveEcho(directive, trimmedContext));
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const reply = await sendConciergeReply(sessionId, {
        directive,
        context: trimmedContext || undefined,
      });
      if (reply) {
        pushMessage('assistant', reply);
      }
    } catch (err) {
      const message =
        err instanceof HttpError
          ? 'Request failed (' + err.response.status + ').'
          : String(err);
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  const openQuickAction = (action: ConciergeDirective) => {
    if (busy) return;
    if (!sessionId) {
      setNotice('Start the concierge to use quick actions.');
      return;
    }
    setQuickAction(action);
    setQuickContext('');
    setError(null);
  };

  const handleSkipPrompt = () => {
    resetQuickActionState();
    void sendDirective('skip');
  };

  const handleQuickActionSubmit = async () => {
    if (!quickAction) return;
    await sendDirective(quickAction, quickContext);
    resetQuickActionState();
  };

  const snapshotToDisplay = snapshot ?? persistedSnapshot;

  const snapshotIdentityDefaults = useMemo(() => {
    const payload = (snapshotToDisplay ?? null) as SnapshotPayload | null;
    const valuesMap = payload?.valuesMap ?? null;
    const identity = payload?.identity ?? null;

    const valuesPronouns =
      typeof valuesMap?.pronouns === 'string' ? valuesMap.pronouns.trim() : '';
    const identityPronouns =
      typeof identity?.pronouns === 'string' ? identity.pronouns.trim() : '';

    return {
      pronouns: identityPronouns || valuesPronouns,
      genderIdentities: normalizeIdentityArray(
        identity?.genderIdentities ?? valuesMap?.gender_identities ?? [],
      ),
      sexualOrientations: normalizeIdentityArray(
        identity?.sexualOrientations ?? valuesMap?.orientation ?? [],
      ),
      relationshipStyles: normalizeIdentityArray(
        identity?.relationshipStyles ?? valuesMap?.relationship_styles ?? [],
      ),
    };
  }, [snapshotToDisplay]);

  const identityInitialValues = useMemo(() => {
    const draftPronouns = (draft.basics.pronouns ?? '').trim();
    const genderDraft = normalizeIdentityArray(draft.basics.genderIdentities ?? []);
    const orientationDraft = normalizeIdentityArray(draft.basics.sexualOrientations ?? []);
    const relationshipDraft = normalizeIdentityArray(draft.basics.relationshipStyles ?? []);

    return {
      pronouns: draftPronouns || snapshotIdentityDefaults.pronouns,
      genderIdentities:
        genderDraft.length ? genderDraft : snapshotIdentityDefaults.genderIdentities,
      sexualOrientations:
        orientationDraft.length ? orientationDraft : snapshotIdentityDefaults.sexualOrientations,
      relationshipStyles:
        relationshipDraft.length ? relationshipDraft : snapshotIdentityDefaults.relationshipStyles,
    };
  }, [
    draft.basics.pronouns,
    draft.basics.genderIdentities,
    draft.basics.sexualOrientations,
    draft.basics.relationshipStyles,
    snapshotIdentityDefaults,
  ]);

  const openIdentityEditor = () => {
    if (!activeEmail) {
      setNotice('Add your email above so we can save updates.');
      return;
    }
    setIdentityEditorOpen(true);
    setError(null);
  };

  const handleIdentitySave = async ({
    pronouns,
    genderIdentities,
    sexualOrientations,
    relationshipStyles,
  }: {
    pronouns: string | null;
    genderIdentities: string[];
    sexualOrientations: string[];
    relationshipStyles: string[];
  }) => {
    const email = activeEmail;
    if (!email) {
      setNotice('Add your email above so we can save updates.');
      return;
    }
    const normalized = {
      pronouns: pronouns && pronouns.trim().length ? pronouns.trim() : null,
      genderIdentities: normalizeIdentityArray(genderIdentities),
      sexualOrientations: normalizeIdentityArray(sexualOrientations),
      relationshipStyles: normalizeIdentityArray(relationshipStyles),
    };
    if (
      !normalized.genderIdentities.length ||
      !normalized.sexualOrientations.length ||
      !normalized.relationshipStyles.length
    ) {
      setError('Add at least one option to save your identity details.');
      return;
    }
    setIdentitySaving(true);
    setError(null);
    setNotice(null);
    try {
      const updatedSnapshot = (await updateConciergeSnapshotIdentity(email, normalized)) as Snapshot;
      setSnapshot(updatedSnapshot);
      setPersistedSnapshot(updatedSnapshot);
      setSnapshotUpdatedAt(new Date().toISOString());
      updateDraft('basics', {
        pronouns: normalized.pronouns ?? undefined,
        genderIdentities: normalized.genderIdentities,
        sexualOrientations: normalized.sexualOrientations,
        relationshipStyles: normalized.relationshipStyles,
      });
      await saveDraft({ background: true });
      setNotice('Identity updated.');
      setIdentityEditorOpen(false);
    } catch (err) {
      console.error('identity update error:', err);
      setError('Could not update identity. Please try again.');
    } finally {
      setIdentitySaving(false);
    }
  };

  const buildGreetingMessage = useCallback(() => {
    const trimmedName = name.trim();
    if (!trimmedName.length) {
      return null;
    }
    const intro = personaIntro(trimmedName);
    const calibration = profilerCalibration;
    const ready = Boolean(calibration?.ready || profilerOverride);
    const confidencePct =
      calibration && typeof calibration.confidence === "number"
        ? Math.round(calibration.confidence * 100)
        : null;
    const highlights = calibration?.summaryLines?.slice(-4) ?? [];

    if (ready) {
      const segments: string[] = [intro, PROFILER_INTRO];
      if (confidencePct !== null) {
        segments.push(`We're sitting at ${confidencePct}% confidence on your profile.`);
      }
      if (highlights.length) {
        segments.push(`Key signals on my radar:\n${highlights.map((line) => `- ${line}`).join("\n")}`);
      }
      segments.push("Ask for intros, request refinements, or share more context and I'll adapt in real time.");
      return segments.join("\n\n");
    }

    if (confidencePct !== null) {
      return `${intro} ${PROFILER_INTRO} Confidence is at ${confidencePct}%. Finish the quick calibration above so I can unlock intros and dig deeper with you.`;
    }

    return `${intro} ${PROFILER_INTRO} Share a bit more in the intake and I'll dive in with you.`;
  }, [name, profilerCalibration, profilerOverride]);

  const begin = useCallback(async () => {
    const email = activeEmail;
    if (!email) {
      setNotice('Add your email above so we can personalize the concierge and keep your progress saved.');
      setMatchesError(null);
      return;
    }
    const trimmedName = name.trim();
    if (!trimmedName.length) {
      setError('Share your name so the concierge can greet you.');
      return;
    }
    if (profilerCalibration && !profilerCalibration.ready && !profilerOverride) {
      setNotice('Finish the quick calibration above so the concierge can skip repeats.');
      setMatchesError(null);
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
      setSnapshot(null);
      setMessages([]);
      resetQuickActionState();
      resetMatches();
      try {
      try {
        await saveDraft({ background: true });
      } catch (draftError) {
        console.warn('concierge draft sync failed:', draftError);
      }
      const calibrationLines = profilerCalibration?.summaryLines ?? [];
      const limitedCalibrationLines = calibrationLines.slice(-8);
      const hasProfilerCalibration = limitedCalibrationLines.length > 0 && Boolean(profilerCalibration);
      let calibrationSummary: string | undefined;
      if (hasProfilerCalibration && profilerCalibration) {
        const questionCount = profilerCalibration.questionCount;
        const confidencePct = Math.round(profilerCalibration.confidence * 100);
        const questionLabel = questionCount === 1 ? '' : 's';
        calibrationSummary = `Profiler calibration locked ${confidencePct}% confidence after ${questionCount} question${questionLabel}:\n- ${limitedCalibrationLines.join('\n- ')}`;
      }
      const summarySegments: string[] = [];
      if (intakeSummary) {
        summarySegments.push(intakeSummary);
      } else if (storedSummary) {
        summarySegments.push(storedSummary);
      }
      if (calibrationSummary) {
        summarySegments.push(calibrationSummary);
      }
      const summaryForRequest = summarySegments.length ? summarySegments.join('\n\n') : undefined;
      const calibrationPayload = hasProfilerCalibration
        ? { summary: calibrationSummary, highlights: limitedCalibrationLines }
        : undefined;
      const {
        sessionId: newSessionId,
        reply,
        savedSnapshot,
        savedSnapshotUpdatedAt,
        savedIntakeSummary,
      } = await startConciergeIntake(trimmedName, summaryForRequest, email, calibrationPayload);
      setSessionId(newSessionId);
      setChatOpen(true);
      const greeting = buildGreetingMessage();
      if (greeting) {
        pushMessage('assistant', greeting);
      }
      if (savedSnapshot) {
        const snapshotPayload = savedSnapshot as Snapshot;
        setPersistedSnapshot(snapshotPayload);
        setSnapshot(snapshotPayload);
        setNotice(
          'Welcome back! Your saved profile is loaded. You can tap "See Matches" anytime or continue the intake.',
        );
      }
      if (savedSnapshotUpdatedAt) {
        setSnapshotUpdatedAt(savedSnapshotUpdatedAt);
      }
      if (savedIntakeSummary) {
        setStoredSummary(savedIntakeSummary);
      }
      if (reply) {
        pushMessage('assistant', reply);
      }
    } catch (err) {
      const message =
        err instanceof HttpError ? `Request failed (${err.response.status}).` : String(err);
      setError(message);
    } finally {
      setBusy(false);
    }
  }, [
    activeEmail,
    name,
    profilerCalibration,
    profilerOverride,
    buildGreetingMessage,
    resetQuickActionState,
    resetMatches,
    saveDraft,
    intakeSummary,
    storedSummary,
    pushMessage,
  ]);

  useEffect(() => {
    if (!autoLaunchRequested) {
      return;
    }
    if (autoLaunchAttemptedRef.current) {
      return;
    }
    if (sessionId || busy) {
      return;
    }
    const email = activeEmail;
    const trimmedName = name.trim();
    if (!email || !trimmedName.length) {
      return;
    }
    const allowAutoLaunch = autoLaunchOverrideRequested || profilerOverride;
    if (profilerCalibration && !profilerCalibration.ready && !allowAutoLaunch) {
      return;
    }
    autoLaunchAttemptedRef.current = true;
    void begin();
  }, [
    autoLaunchRequested,
    sessionId,
    busy,
    activeEmail,
    name,
    profilerCalibration,
    profilerOverride,
    autoLaunchOverrideRequested,
    begin,
  ]);

  useEffect(() => {
    if (!sessionId) {
      calibrationReminderSentRef.current = false;
      return;
    }
    if (!profilerCalibration || profilerCalibration.ready) {
      calibrationReminderSentRef.current = false;
      return;
    }
    if (calibrationReminderSentRef.current) {
      return;
    }
    const confidencePct = Math.round(profilerCalibration.confidence * 100);
    const questionsRemaining =
      profilerCalibration.questionCount === 0
        ? 'We have a few high-signal prompts waiting above.'
        : `We've logged ${profilerCalibration.questionCount} prompt${
            profilerCalibration.questionCount === 1 ? '' : 's'
          } so far.`;
    pushMessage(
      'assistant',
      `Let's keep building your concierge snapshot. Confidence is at ${confidencePct}%. ${questionsRemaining} Scroll up to the quick calibration section to answer or skip the remaining prompts, and I'll adapt the chat once we're done.`,
    );
    calibrationReminderSentRef.current = true;
  }, [profilerCalibration, pushMessage, sessionId]);

  const send = async () => {
    if (!sessionId || !input.trim()) return;
    const text = input.trim();
    setInput('');
    resetQuickActionState();
    pushMessage('user', text);
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const reply = await sendConciergeReply(sessionId, { text });
      if (reply) {
        pushMessage('assistant', reply);
      }
    } catch (err) {
      const message =
        err instanceof HttpError ? `Request failed (${err.response.status}).` : String(err);
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    if (!sessionId) return;
    const email = activeEmail;
    if (!email) {
      setNotice('Add your email above so we can save your profile and load it next time.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = (await completeConciergeIntake(
        sessionId,
        email,
      )) as Snapshot;
      setSnapshot(result);
      setPersistedSnapshot(result);
      setSnapshotUpdatedAt(new Date().toISOString());
      if (intakeSummary || storedSummary) {
        setStoredSummary(intakeSummary || storedSummary);
      }
      setNotice('Profile saved. Tap "See Matches" to explore your suggestions.');
      resetMatches();
      setSessionId(null);
      setMessages([]);
      resetQuickActionState();
    } catch (err) {
      const message =
        err instanceof HttpError ? `Request failed (${err.response.status}).` : String(err);
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  const seeMatches = async () => {
    if (!snapshotToDisplay) {
      setMatchesError('Build or load your profile to see matches.');
      return;
    }
    setMatchesBusy(true);
    setMatchesError(null);
    resetMatches();
    try {
      const results = await fetchMatchSuggestions(snapshotToDisplay, name.trim() || 'You');
      setSuggestions(results);
      if (!results.length) {
        setMatchesError('No matches ready yet. Update your snapshot and try again.');
      }
    } catch (err) {
      const message =
        err instanceof HttpError
          ? `Request failed (${err.response.status}).`
          : 'Could not load matches right now.';
      setMatchesError(message);
    } finally {
      setMatchesBusy(false);
    }
  };

  const handleOpeners = async (suggestion: MatchSuggestion) => {
    const yourName = name.trim() || 'You';
    setOpenersLoadingId(suggestion.id);
    setMatchesError(null);
    try {
      const result = await fetchMatchOpeners(yourName, suggestion.name, suggestion.brief);
      setOpenersById((prev) => ({ ...prev, [suggestion.id]: result }));
    } catch (err) {
      const message =
        err instanceof HttpError
          ? `Request failed (${err.response.status}).`
          : 'Could not fetch openers right now.';
      setMatchesError(message);
    } finally {
      setOpenersLoadingId(null);
    }
  };

  const loadIntroDraftForSuggestion = async (
    suggestion: MatchSuggestion,
    setLoadingId: (value: string | null) => void,
    options?: { force?: boolean; errorMessage?: string },
  ) => {
    if (!options?.force) {
      const existing = introDraftsById[suggestion.id];
      if (existing) {
        return existing;
      }
    }
    const yourName = name.trim() || 'You';
    setLoadingId(suggestion.id);
    setMatchesError(null);
    try {
      const draftResult = await fetchIntroDraft(yourName, suggestion.name, suggestion.brief);
      setIntroDraftsById((prev) => ({ ...prev, [suggestion.id]: draftResult }));
      return draftResult;
    } catch (err) {
      const message =
        err instanceof HttpError
          ? `Request failed (${err.response.status}).`
          : options?.errorMessage ?? 'Could not draft an intro right now.';
      setMatchesError(message);
      return null;
    } finally {
      setLoadingId(null);
    }
  };

  const handleDateIdea = async (suggestion: MatchSuggestion) => {
    await loadIntroDraftForSuggestion(suggestion, setDateIdeaLoadingId, {
      force: true,
      errorMessage: 'Could not suggest a date idea right now.',
    });
  };

  const handleIntroDraft = async (suggestion: MatchSuggestion) => {
    await loadIntroDraftForSuggestion(suggestion, setIntroLoadingId, {
      force: true,
      errorMessage: 'Could not draft an intro right now.',
    });
  };

  const loadChatMessages = useCallback(
    async (suggestion: MatchSuggestion, options: { force?: boolean } = {}) => {
      const chat = suggestion.chat;
      if (!chat || !chat.canChat) {
        return;
      }
      if (!options.force && chatLoadedById[suggestion.id]) {
        return;
      }
      const email = ensureChatEmail();
      if (!email) {
        return;
      }
      setChatLoadingId(suggestion.id);
      setChatErrorById((prev) => ({ ...prev, [suggestion.id]: null }));
      try {
        const response = await fetchMatchChatMessages(email, chat.matchId);
        setChatMessagesById((prev) => ({ ...prev, [suggestion.id]: response.messages }));
        const lastMessage = response.chat.lastMessage
          ? response.chat.lastMessage
          : (() => {
              const list = response.messages;
              if (!list.length) return null;
              const last = list[list.length - 1];
              return last
                ? { body: last.body, senderId: last.senderId, createdAt: last.createdAt }
                : null;
            })();
        setSuggestionChat(suggestion.id, () => ({
          ...response.chat,
          lastMessage,
        }));
        setChatLoadedById((prev) => ({ ...prev, [suggestion.id]: true }));
      } catch (err) {
        console.error('load chat messages error:', err);
        setChatErrorById((prev) => ({
          ...prev,
          [suggestion.id]: 'Could not load messages. Try again.',
        }));
      } finally {
        setChatLoadingId(null);
      }
    },
    [chatLoadedById, ensureChatEmail, setSuggestionChat],
  );

  useEffect(() => {
    if (!activeEmail) {
      return;
    }
    suggestions.forEach((suggestion) => {
      if (suggestion.chat?.canChat && !chatLoadedById[suggestion.id]) {
        void loadChatMessages(suggestion);
      }
    });
  }, [activeEmail, suggestions, chatLoadedById, loadChatMessages]);

  const handleChatConsent = useCallback(
    async (suggestion: MatchSuggestion, confirm = true) => {
      const email = ensureChatEmail();
      if (!email) {
        return;
      }
      if (!suggestion.chat && confirm) {
        setChatErrorById((prev) => ({
          ...prev,
          [suggestion.id]: 'Chat will unlock once the concierge introduces you to this match.',
        }));
        return;
      }
      setChatBusyId(suggestion.id);
      setChatErrorById((prev) => ({ ...prev, [suggestion.id]: null }));
      try {
        const chatState = await confirmMatchChat(email, suggestion.id, { confirm });
        setSuggestionChat(suggestion.id, (previous) => ({
          ...chatState,
          lastMessage: chatState.lastMessage ?? previous?.lastMessage ?? null,
        }));
        if (!confirm) {
          setChatMessagesById((prev) => {
            const next = { ...prev };
            delete next[suggestion.id];
            return next;
          });
          setChatLoadedById((prev) => ({ ...prev, [suggestion.id]: false }));
          setChatInputById((prev) => {
            const next = { ...prev };
            delete next[suggestion.id];
            return next;
          });
        } else if (chatState.canChat) {
          setChatLoadedById((prev) => ({ ...prev, [suggestion.id]: false }));
          await loadChatMessages({ ...suggestion, chat: chatState }, { force: true });
        }
      } catch (err) {
        console.error('chat consent error:', err);
        setChatErrorById((prev) => ({
          ...prev,
          [suggestion.id]:
            err instanceof Error ? err.message : 'Could not update chat preference.',
        }));
      } finally {
        setChatBusyId(null);
      }
    },
    [ensureChatEmail, loadChatMessages, setSuggestionChat],
  );

  const handleChatSend = useCallback(
    async (suggestion: MatchSuggestion) => {
      const chat = suggestion.chat;
      if (!chat || !chat.canChat) {
        setNotice('Confirm the chat with this match to start messaging.');
        return;
      }
      const email = ensureChatEmail();
      if (!email) {
        return;
      }
      const draftMessage = (chatInputById[suggestion.id] ?? '').trim();
      if (!draftMessage || chatSendBusyId === suggestion.id) {
        return;
      }
      setChatSendBusyId(suggestion.id);
      setChatErrorById((prev) => ({ ...prev, [suggestion.id]: null }));
      try {
        const response = await sendMatchChatMessage(email, chat.matchId, draftMessage);
        if (!response.ok) {
          if (
            response.code === "MESSAGE_NEEDS_EDIT_SOLICITATION" ||
            response.code === "MESSAGE_BLOCKED_OUTBOUND_LINKS" ||
            response.code === "MESSAGE_NEEDS_EDIT_JOB_SOLICITATION"
          ) {
            setGuardrailSignalId(response.signalId ?? null);
            setGuardrailMessage(response.userMessage ?? null);
            setGuardrailOpen(true);
            return;
          }
          if (
            response.code === "MESSAGING_COOLDOWN_SOLICITATION" ||
            response.code === "MESSAGING_COOLDOWN_JOB_SOLICITATION"
          ) {
            const retry =
              typeof response.retryAfterSeconds === "number" && response.retryAfterSeconds > 0
                ? ` Try again in about ${Math.ceil(response.retryAfterSeconds / 60)} minutes.`
                : "";
            setChatErrorById((prev) => ({
              ...prev,
              [suggestion.id]: `Messaging is temporarily restricted due to repeated job solicitation attempts.${retry}`,
            }));
            return;
          }
          setChatErrorById((prev) => ({
            ...prev,
            [suggestion.id]: 'Could not send message. Try again.',
          }));
          return;
        }
        setChatMessagesById((prev) => ({
          ...prev,
          [suggestion.id]: [...(prev[suggestion.id] ?? []), response.message],
        }));
        setChatInputById((prev) => ({ ...prev, [suggestion.id]: '' }));
        setSuggestionChat(suggestion.id, (previous) => ({
          ...(previous ?? chat),
          lastMessage: {
            body: response.message.body,
            senderId: response.message.senderId,
            createdAt: response.message.createdAt,
          },
        }));
      } catch (err) {
        console.error('chat message send error:', err);
        setChatErrorById((prev) => ({
          ...prev,
          [suggestion.id]: 'Could not send message. Try again.',
        }));
      } finally {
        setChatSendBusyId(null);
      }
    },
    [chatInputById, chatSendBusyId, ensureChatEmail, setSuggestionChat],
  );

  const canCheckProfile = Boolean(normalizeEmail(emailInput) ?? wizardEmail);
  const hasSnapshot = Boolean(snapshotToDisplay);
  const gatingActive = useMemo(() => {
    if (!profilerCalibration) return false;
    if (profilerOverride || sessionId) return false;
    return !profilerCalibration.ready;
  }, [profilerCalibration, profilerOverride, sessionId]);
  const calibrationLinesForDisplay = profilerCalibration?.summaryLines ?? [];
  const calibrationConfidencePct = profilerCalibration ? Math.round(profilerCalibration.confidence * 100) : null;

  useEffect(() => {
    if (sessionId) {
      setChatOpen(true);
    }
  }, [sessionId]);

  useEffect(() => {
    if (!chatOpen) {
      document.body.style.overflow = '';
      return;
    }
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [chatOpen]);

  useEffect(() => {
    if (!profilerCalibration?.answers?.length) {
      return;
    }
    const lifestyleUpdates: Partial<IntakeDraft['dealbreakers']['lifestyle']> = {};
    let distanceKm: number | undefined;
    let conciergeFocus: string | undefined;

    profilerCalibration.answers.forEach((answerEntry) => {
      if (answerEntry.raw.kind === 'single') {
        const choice = answerEntry.raw.choice;
        switch (answerEntry.id) {
          case 'dealbreaker_children': {
            const mapped =
              choice === 'Yes' ? 'yes' : choice === 'No' ? 'no' : choice === 'Open to either' ? 'open' : undefined;
            if (mapped) {
              lifestyleUpdates.wantsKids = mapped as 'yes' | 'no' | 'open';
            }
            break;
          }
          case 'dealbreaker_smoking': {
            lifestyleUpdates.smoking = choice === 'Yes' ? 'no' : undefined;
            break;
          }
          case 'dealbreaker_distance': {
            distanceKm =
              choice === '<=5 km'
                ? 5
                : choice === '<=15 km'
                ? 15
                : choice === '<=25 km'
                ? 25
                : choice === '<=50 km'
                ? 50
                : choice === 'Any distance'
                ? 9999
                : undefined;
            break;
          }
          case 'single_concierge_expectation': {
            conciergeFocus = choice;
            break;
          }
          default:
            break;
        }
      }
    });

    if (Object.keys(lifestyleUpdates).length) {
      updateDraft('dealbreakers', {
        lifestyle: {
          ...draft.dealbreakers.lifestyle,
          ...lifestyleUpdates,
        },
      });
    }

    if (distanceKm !== undefined) {
      updateDraft('location', {
        willingToTravelKm: distanceKm === 9999 ? undefined : distanceKm,
      });
    }

    if (conciergeFocus) {
      const existingNote = draft.review.notesForMatchmaker?.trim();
      const focusLine = `Concierge focus preference: ${conciergeFocus}`;
      updateDraft('review', {
        notesForMatchmaker: existingNote?.length ? `${existingNote}\n${focusLine}` : focusLine,
      });
    }
  }, [draft.dealbreakers.lifestyle, draft.location, draft.review.notesForMatchmaker, profilerCalibration, updateDraft]);

  return (
    <div className="min-h-screen bg-slate-50">
      <main className="mx-auto flex max-w-4xl flex-col gap-6 px-4 pt-10 pb-32">
        <UnifiedProfilerPanel
          intakeDraft={draft}
          snapshot={persistedSnapshot ?? snapshot}
          onCalibrationUpdate={handleCalibrationUpdate}
        />
        <div className="space-y-3">
          <p className="text-sm font-semibold uppercase tracking-widest text-indigo-500">
            Concierge
          </p>
          <h1 className="text-3xl font-semibold text-slate-900">Concierge Intake Chat</h1>
          <p className="max-w-2xl text-base text-slate-600">{INTRO_COPY}</p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:gap-6">
            <div className="flex-1">
              <label className="text-sm font-medium text-slate-700" htmlFor="concierge-email">
                Contact email
              </label>
              <input
                id="concierge-email"
                className="mt-1 w-full rounded-xl border border-slate-300 px-4 py-3 text-base focus:border-indigo-500 focus:outline-none"
                placeholder="email@example.com"
                value={emailInput}
                onChange={handleEmailInputChange}
                disabled={snapshotLoading || busy}
                autoComplete="email"
              />
              <p className="mt-2 text-xs text-slate-500">
                We'll use this to restore any concierge snapshot you've already saved.
              </p>
            </div>
          <div className="flex flex-col items-start gap-2">
            <button
              type="button"
              className="inline-flex items-center justify-center rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
              onClick={checkSavedProfile}
              disabled={snapshotLoading || busy || !canCheckProfile}
            >
              {snapshotLoading ? 'Checking...' : 'Check My Saved Profile'}
            </button>
            <button
              type="button"
              onClick={handleForgetEmail}
              className="text-xs font-medium text-slate-500 transition hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
              disabled={snapshotLoading || busy}
            >
              Forget saved email
            </button>
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Tip: anything you answer below is already shared with the concierge, so you can use the chat to fill the
          remaining gaps instead of repeating yourself.
        </p>
      </div>

      {!sessionId ? (
        gatingActive ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm scroll-mb-[80vh]">
            <div className="flex flex-col gap-3">
              <h2 className="text-lg font-semibold text-slate-900">Finish the quick calibration above</h2>
              <p className="text-sm text-slate-600">
                We're at {calibrationConfidencePct ?? 0}% confidence after{' '}
                {profilerCalibration?.questionCount ?? 0} question{(profilerCalibration?.questionCount ?? 0) === 1 ? '' : 's'}.
                Answer or skip the remaining prompts so the concierge can skip repeats.
              </p>
              {calibrationLinesForDisplay.length ? (
                <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
                  {calibrationLinesForDisplay.slice(-4).map((line, index) => (
                    <li key={index}>{line}</li>
                  ))}
                </ul>
              ) : null}
              <button
                type="button"
                className="inline-flex items-center justify-center self-start rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-100"
                onClick={() => {
                  setProfilerOverride(true);
                  setNotice(null);
                  setChatOpen(true);
                }}
              >
                Open chat anyway
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-col gap-4">
              <label className="text-sm font-medium text-slate-700" htmlFor="concierge-name">
                Your name
              </label>
              <input
                id="concierge-name"
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-base focus:border-indigo-500 focus:outline-none"
                placeholder="How should the concierge greet you?"
                value={name}
                onChange={handleNameChange}
                disabled={busy}
              />
              {profilerCalibration?.ready && calibrationLinesForDisplay.length ? (
                <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                  <p className="font-medium text-slate-500">
                    Calibration highlights ({calibrationConfidencePct ?? 0}% confidence)
                  </p>
                  <ul className="mt-2 list-disc space-y-1 pl-4">
                    {calibrationLinesForDisplay.slice(-4).map((line, index) => (
                      <li key={index}>{line}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
              <button
                type="button"
                className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
                onClick={begin}
                disabled={busy || !activeEmail}
              >
                {busy ? 'Connecting...' : 'Continue with the concierge'}
              </button>
            </div>
          </div>
        )
      ) : (
        <>
          <div className="hidden rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-4">
                <div className="text-sm text-slate-500">Session {sessionId.slice(0, 8)}</div>
                <button
                  type="button"
                  className="text-sm font-medium text-indigo-600 hover:text-indigo-500 disabled:opacity-60"
                  onClick={resetSession}
                  disabled={busy}
                >
                  Start over
                </button>
              </div>
              <div className="flex max-h-[360px] flex-col gap-3 overflow-y-auto pr-2">
                {messages.map((message) => (
                  <MessageBubble key={message.id} message={message} />
                ))}
                <div ref={chatEndRef} className="h-2 scroll-mb-[80vh]" />
              </div>
              <div className="flex flex-col gap-3">
                <label className="text-sm font-medium text-slate-700" htmlFor="concierge-reply">
                  Your reply
                </label>
                <div className="flex flex-col gap-3 md:flex-row md:items-center">
                  <input
                    id="concierge-reply"
                    className="flex-1 rounded-xl border border-slate-300 px-4 py-3 text-base focus:border-indigo-500 focus:outline-none"
                    placeholder="Share details, ask for clarity, or guide the chat."
                    value={input}
                    onChange={(event) => setInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey) {
                        event.preventDefault();
                        send();
                      }
                    }}
                    disabled={busy}
                  />
                  <button
                    type="button"
                    className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
                    onClick={send}
                    disabled={busy || !input.trim()}
                  >
                    Send
                  </button>
                </div>
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="rounded-full border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                      onClick={handleSkipPrompt}
                      disabled={busy}
                    >
                      Skip question
                    </button>
                    <button
                      type="button"
                      className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-600 transition hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-60"
                      onClick={() => openQuickAction('refine')}
                      disabled={busy}
                    >
                      Ask differently
                    </button>
                  </div>
                  {quickAction ? (
                    <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <label className="text-xs font-medium text-slate-600">
                        {quickAction === 'refine'
                          ? 'Add context for how you want it rephrased (optional)'
                          : 'Share vibe, budget, or timing for the idea (optional)'}
                      </label>
                      <input
                        className="rounded-md border border-slate-300 px-3 py-1.5 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-300 disabled:cursor-not-allowed disabled:opacity-60"
                        value={quickContext}
                        onChange={(event) => setQuickContext(event.target.value)}
                        placeholder={
                          quickAction === 'refine'
                            ? 'Example: focus on weekday availability or distance'
                            : 'Example: budget-friendly weekday spot near Bishop Arts'
                        }
                        disabled={busy}
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                          onClick={handleQuickActionSubmit}
                          disabled={busy}
                        >
                          Send request
                        </button>
                        <button
                          type="button"
                          className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                          onClick={resetQuickActionState}
                          disabled={busy}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <button
                    type="button"
                    className="inline-flex items-center justify-center rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
                    onClick={finish}
                    disabled={busy || !activeEmail}
                  >
                    Finish & Save Profile
                  </button>
                </div>
              </div>
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">Concierge chat</h3>
                  <p className="text-sm text-slate-600">
                    Continue your conversation in a dedicated window so the reply box never gets cut off.
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-400">{sessionId.slice(0, 8)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
                  onClick={() => setChatOpen(true)}
                  disabled={busy}
                >
                  Open concierge chat
                </button>
                <button
                  type="button"
                  className="inline-flex items-center justify-center rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
                  onClick={finish}
                  disabled={busy || !activeEmail}
                >
                  Save & finish intake
                </button>
                <button
                  type="button"
                  className="inline-flex items-center justify-center rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                  onClick={seeMatches}
                  disabled={busy}
                >
                  See matches
                </button>
              </div>
            </div>
          </div>
        </>
        )}

      {chatOpen ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 px-4 py-6 sm:items-center sm:px-6">
          <div
            className="absolute inset-0"
            role="button"
            tabIndex={0}
            aria-label="Close concierge chat"
            onClick={handleCloseChat}
            onKeyDown={(event) => {
              if (event.key === 'Escape' || event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                handleCloseChat();
              }
            }}
          />
          <div className="relative flex h-full min-h-0 w-full max-w-4xl flex-col bg-white shadow-2xl sm:h-[90vh] sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <h2 className="text-base font-semibold text-slate-900">Concierge Intake Chat</h2>
              <button
                type="button"
                className="rounded-full border border-slate-200 p-2 text-slate-500 transition hover:text-slate-800"
                onClick={handleCloseChat}
              >
                <span className="sr-only">Close chat</span>
                ×
              </button>
            </div>
            {gatingActive && !sessionId ? (
              <div className="flex flex-1 min-h-0 flex-col items-center justify-center gap-4 px-6 text-center">
                <h3 className="text-lg font-semibold text-slate-900">Finish the quick calibration first</h3>
                <p className="text-sm text-slate-600">
                  We&apos;re at {calibrationConfidencePct ?? 0}% confidence after{' '}
                  {profilerCalibration?.questionCount ?? 0} question
                  {(profilerCalibration?.questionCount ?? 0) === 1 ? '' : 's'}. Answer or skip the remaining prompts so
                  the concierge can skip repeats.
                </p>
                {calibrationLinesForDisplay.length ? (
                  <ul className="list-disc space-y-1 text-left text-sm text-slate-600">
                    {calibrationLinesForDisplay.slice(-6).map((line, index) => (
                      <li key={index}>{line}</li>
                    ))}
                  </ul>
                ) : null}
                <button
                  type="button"
                  className="rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500"
                  onClick={handleCloseChat}
                >
                  Got it
                </button>
              </div>
            ) : sessionId ? (
              <div className="flex flex-1 min-h-0 flex-col">
                <div className="flex-1 space-y-3 overflow-y-auto px-6 py-4">
                  {messages.map((message) => (
                    <MessageBubble key={message.id} message={message} />
                  ))}
                  <div ref={chatEndRef} />
                </div>
                <div className="border-t border-slate-200 bg-white px-6 py-4">
                  <div className="flex flex-col gap-3">
                    <label className="text-sm font-medium text-slate-700" htmlFor="concierge-reply-overlay">
                      Your reply
                    </label>
                    <div className="flex flex-col gap-3 md:flex-row md:items-center">
                      <input
                        id="concierge-reply-overlay"
                        className="flex-1 rounded-xl border border-slate-300 px-4 py-3 text-base focus:border-indigo-500 focus:outline-none"
                        placeholder="Share details, ask for clarity, or guide the chat."
                        value={input}
                        onChange={(event) => setInput(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' && !event.shiftKey) {
                            event.preventDefault();
                            send();
                          }
                        }}
                        disabled={busy}
                      />
                      <button
                        type="button"
                        className="inline-flex items-center justify-center rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
                        onClick={send}
                        disabled={busy || !input.trim()}
                      >
                        Send
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className="rounded-full border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                        onClick={handleSkipPrompt}
                        disabled={busy}
                      >
                        Skip question
                      </button>
                      <button
                        type="button"
                        className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-600 transition hover:bg-indigo-100 disabled:cursor-not-allowed disabled:opacity-60"
                        onClick={() => openQuickAction('refine')}
                        disabled={busy}
                      >
                        Ask differently
                      </button>
                    </div>
                    {quickAction ? (
                      <div className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <label className="text-xs font-medium text-slate-600">
                          {quickAction === 'refine'
                            ? 'Add context for how you want it rephrased (optional)'
                            : 'Share vibe, budget, or timing for the idea (optional)'}
                        </label>
                        <input
                          className="rounded-md border border-slate-300 px-3 py-1.5 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-300 disabled:cursor-not-allowed disabled:opacity-60"
                          value={quickContext}
                          onChange={(event) => setQuickContext(event.target.value)}
                          placeholder={
                            quickAction === 'refine'
                              ? 'Example: focus on weekday availability or distance'
                              : 'Example: budget-friendly weekday spot near Bishop Arts'
                          }
                          disabled={busy}
                        />
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                            onClick={handleQuickActionSubmit}
                            disabled={busy}
                          >
                            Send request
                          </button>
                          <button
                            type="button"
                            className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                            onClick={resetQuickActionState}
                            disabled={busy}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : null}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        className="inline-flex items-center justify-center rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
                        onClick={finish}
                        disabled={busy || !activeEmail}
                      >
                        Save & finish intake
                      </button>
                      <button
                        type="button"
                        className="inline-flex items-center justify-center rounded-xl border border-slate-300 px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60"
                        onClick={seeMatches}
                        disabled={busy}
                      >
                        See matches
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
                <h3 className="text-lg font-semibold text-slate-900">Ready when you are</h3>
                <p className="text-sm text-slate-600">
                  Share your email and hit “Continue with the concierge” above to start a session.
                </p>
                <button
                  type="button"
                  className="rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500"
                  onClick={handleCloseChat}
                >
                  Close window
                </button>
              </div>
            )}
          </div>
        </div>
      ) : null}

        {snapshotToDisplay || snapshotLoading ? (
          <>
            <SnapshotPreview
              snapshot={(snapshotToDisplay ?? {}) as Snapshot}
              updatedAt={snapshotUpdatedAt}
              loading={snapshotLoading}
              onEditIdentity={openIdentityEditor}
              identityEditing={identitySaving}
            />
            {identityEditorOpen ? (
              <IdentityEditor
                initialPronouns={identityInitialValues.pronouns}
                initialGenderIdentities={identityInitialValues.genderIdentities}
                initialSexualOrientations={identityInitialValues.sexualOrientations}
                initialRelationshipStyles={identityInitialValues.relationshipStyles}
                onSave={handleIdentitySave}
                onCancel={() => {
                  if (!identitySaving) {
                    setIdentityEditorOpen(false);
                  }
                }}
                saving={identitySaving}
              />
            ) : null}
          </>
        ) : null}


        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-xl font-semibold text-slate-900">My Plans</h2>
              <p className="text-sm text-slate-500">
                Manage confirmed plans, reminders, reschedules, and new time suggestions with the
                concierge.
              </p>
            </div>
            <button
              type="button"
              className="inline-flex items-center justify-center rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-slate-400 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
              onClick={handleRefreshPlans}
              disabled={plansLoading}
            >
              {plansLoading ? 'Refreshing...' : 'Refresh'}
            </button>
          </div>

          {!activeEmail ? (
            <p className="mt-3 text-sm text-slate-500">
              Add your email above to load any plans saved by the concierge.
            </p>
          ) : null}

          {plansError ? (
            <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {plansError}
            </div>
          ) : null}

          {plansLoading ? <p className="mt-3 text-sm text-slate-500">Loading plans...</p> : null}

          {activeEmail && !plansLoading && !plans.length && !plansError ? (
            <p className="mt-3 text-sm text-slate-500">
              No confirmed plans yet. Draft an intro and ask the concierge to lock one in.
            </p>
          ) : null}

          {plans.length ? (
            <div className="mt-4 space-y-4">
              {plans.map((plan) => {
                const reminder = plan.reminder ?? null;
                const formValues = rescheduleValues[plan.id] ?? {
                  day: plan.day ?? '',
                  window: plan.window ?? '',
                  vibe: plan.vibe ?? '',
                  area: plan.area ?? '',
                  notes: plan.notes ?? '',
                };
                const suggestionsList = timeSuggestionsById[plan.id] ?? [];
                const isRescheduleOpen = Boolean(rescheduleOpen[plan.id]);
                const isReminderBusy = reminderBusyId === plan.id;
                const isRescheduleBusy = rescheduleBusyId === plan.id;
                const isSuggestBusy = suggestBusyId === plan.id;
                const isCancelBusy = cancelBusyId === plan.id;
                const matchedPreset: ReminderPreset | null = (() => {
                  if (!reminder) {
                    return null;
                  }
                  if (
                    reminder.preset &&
                    REMINDER_OPTIONS.some((option) => option.value === reminder.preset)
                  ) {
                    return reminder.preset as ReminderPreset;
                  }
                  const entry = Object.entries(REMINDER_PRESET_MINUTES).find(
                    ([, minutes]) => minutes === reminder.minutesBefore,
                  );
                  return (entry?.[0] as ReminderPreset | undefined) ?? null;
                })();
                const isNoneSelected = !reminder;
                const googleUrl = planGoogleUrl(plan);
                const locationSummary = [plan.vibe, plan.area].filter(Boolean).join(' - ');
                return (
                  <div
                    key={plan.id}
                    className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-5"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="space-y-1">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          With {plan.withName}
                        </p>
                        <h3 className="text-lg font-semibold text-slate-900">
                          {plan.title || 'Plan'}
                        </h3>
                        <p className="text-sm text-slate-600">
                          {[plan.day, plan.window].filter(Boolean).join(' - ') ||
                            'Day and time TBD'}
                        </p>
                        <p className="text-sm text-slate-500">
                          {locationSummary || 'Details pending'}
                        </p>
                        {plan.notes ? (
                          <p className="mt-2 rounded-lg bg-white px-3 py-2 text-sm text-slate-600">
                            {plan.notes}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex flex-col items-start gap-2 text-left sm:items-end sm:text-right">
                        <span
                          className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${
                            plan.status === 'confirmed'
                              ? 'bg-emerald-100 text-emerald-700'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {plan.status === 'confirmed' ? 'Confirmed' : 'Canceled'}
                        </span>
                        <p className="text-xs text-slate-500">
                          Created {formatLocalDateTime(plan.createdAt)}
                        </p>
                        {reminder ? (
                          <p className="text-xs text-slate-500">
                            Reminder {reminder.dismissed ? 'marked done' : 'set for'}{' '}
                            {formatLocalDateTime(reminder.triggerAtUtc)}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <p className="text-sm font-semibold text-slate-700">Reminder</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                            isNoneSelected
                              ? 'border-indigo-600 bg-indigo-600 text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:text-slate-900'
                          }`}
                          onClick={() => handleReminderPreset(plan, null)}
                          disabled={isReminderBusy}
                        >
                          None
                        </button>
                        {REMINDER_OPTIONS.map((option) => {
                          const isSelected = matchedPreset === option.value;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition ${
                                isSelected
                                  ? 'border-indigo-600 bg-indigo-600 text-white'
                                  : 'border-slate-300 bg-white text-slate-700 hover:border-slate-400 hover:text-slate-900'
                              }`}
                              onClick={() => handleReminderPreset(plan, option.value)}
                              disabled={isReminderBusy}
                            >
                              {option.label}
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                        <span>
                          Next:{' '}
                          {reminder
                            ? formatLocalDateTime(reminder.triggerAtUtc)
                            : 'No reminder set'}
                        </span>
                        {reminder && reminder.dismissed ? (
                          <span className="text-amber-600">Marked done</span>
                        ) : null}
                        {reminder && !reminder.dismissed ? (
                          <button
                            type="button"
                            className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700 transition hover:border-amber-300 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-60"
                            onClick={() => handleDismissReminder(plan)}
                            disabled={isReminderBusy}
                          >
                            Mark done
                          </button>
                        ) : null}
                      </div>
                    </div>

                    <div className="space-y-3">
                      <button
                        type="button"
                        className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:border-slate-400 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
                        onClick={() => handleToggleReschedule(plan)}
                        disabled={isRescheduleBusy}
                      >
                        {isRescheduleOpen ? 'Close reschedule' : 'Reschedule'}
                      </button>
                      {isRescheduleOpen ? (
                        <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
                          <div className="grid gap-3 md:grid-cols-2">
                            <input
                              className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                              placeholder="Day (e.g., Fri or Sat/Sun)"
                              value={formValues.day}
                              onChange={(event) =>
                                handleRescheduleFieldChange(plan, 'day', event.target.value)
                              }
                            />
                            <input
                              className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                              placeholder="Window (e.g., 6-8 pm)"
                              value={formValues.window}
                              onChange={(event) =>
                                handleRescheduleFieldChange(plan, 'window', event.target.value)
                              }
                            />
                            <input
                              className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                              placeholder="Vibe (e.g., casual wine)"
                              value={formValues.vibe}
                              onChange={(event) =>
                                handleRescheduleFieldChange(plan, 'vibe', event.target.value)
                              }
                            />
                            <input
                              className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                              placeholder="Area (e.g., downtown)"
                              value={formValues.area}
                              onChange={(event) =>
                                handleRescheduleFieldChange(plan, 'area', event.target.value)
                              }
                            />
                          </div>
                          <textarea
                            className="h-24 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                            placeholder="Notes (optional)"
                            value={formValues.notes}
                            onChange={(event) =>
                              handleRescheduleFieldChange(plan, 'notes', event.target.value)
                            }
                          />
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
                              onClick={() => handleApplyReschedule(plan)}
                              disabled={isRescheduleBusy}
                            >
                              {isRescheduleBusy ? 'Saving...' : 'Apply changes'}
                            </button>
                            <button
                              type="button"
                              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:border-slate-400 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
                              onClick={() => handleToggleReschedule(plan)}
                              disabled={isRescheduleBusy}
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </div>

                    <div className="space-y-3">
                      <p className="text-sm font-semibold text-slate-700">Suggest new times</p>
                      <div className="grid gap-3 md:grid-cols-2">
                        <input
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                          placeholder="Your windows (e.g., Sat 6-8 pm; Sun brunch)"
                          value={yourWindowsById[plan.id] ?? ''}
                          onChange={(event) =>
                            setYourWindowsById((prev) => ({
                              ...prev,
                              [plan.id]: event.target.value,
                            }))
                          }
                        />
                        <input
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                          placeholder="Their windows (optional)"
                          value={theirWindowsById[plan.id] ?? ''}
                          onChange={(event) =>
                            setTheirWindowsById((prev) => ({
                              ...prev,
                              [plan.id]: event.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className="inline-flex items-center justify-center rounded-lg bg-violet-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-60"
                          onClick={() => handleSuggestTimes(plan)}
                          disabled={isSuggestBusy}
                        >
                          {isSuggestBusy ? 'Suggesting...' : 'Suggest new times'}
                        </button>
                        {suggestionsList.length ? (
                          <button
                            type="button"
                            className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:border-slate-400 hover:text-slate-900"
                            onClick={() => handleCopyAllSuggestions(plan.id)}
                          >
                            Copy all
                          </button>
                        ) : null}
                      </div>
                      {suggestionsList.length ? (
                        <div className="space-y-3">
                          {suggestionsList.map((suggestion, index) => (
                            <div
                              key={`${plan.id}-suggestion-${index}`}
                              className="rounded-lg border border-slate-200 bg-white p-4"
                            >
                              <div className="text-sm font-semibold text-slate-900">
                                {suggestion.day} - {suggestion.window}
                              </div>
                              <div className="text-sm text-slate-600">
                                {[suggestion.vibe ?? '', suggestion.area ?? '']
                                  .filter(Boolean)
                                  .join(' - ') || 'Details TBD'}
                              </div>
                              <p className="mt-2 text-xs text-slate-500">{suggestion.why}</p>
                              <div className="mt-3 flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
                                  onClick={() => handleApplySuggested(plan, suggestion)}
                                  disabled={isRescheduleBusy}
                                >
                                  {isRescheduleBusy ? 'Applying...' : 'Apply'}
                                </button>
                                <button
                                  type="button"
                                  className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:border-slate-400 hover:text-slate-900"
                                  onClick={() => handleCopySuggestion(suggestion)}
                                >
                                  Copy
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                        onClick={() => handleCopyPlan(plan)}
                      >
                        Copy summary
                      </button>
                      <button
                        type="button"
                        className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
                        onClick={() => openExternalUrl(googleUrl)}
                      >
                        Add to Google
                      </button>
                      <button
                        type="button"
                        className="inline-flex items-center justify-center rounded-lg bg-slate-700 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-600 disabled:cursor-not-allowed disabled:opacity-60"
                        onClick={() => {
                          const email = requireEmailForPlans();
                          if (!email) return;
                          openExternalUrl(planAppleUrl(email, plan.id, plan.exportToken));
                        }}
                      >
                        Add to Apple
                      </button>
                      <button
                        type="button"
                        className="inline-flex items-center justify-center rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-60"
                        onClick={() => {
                          const email = requireEmailForPlans();
                          if (!email) return;
                          openExternalUrl(planIcsUrl(email, plan.id, plan.exportToken));
                        }}
                      >
                        Download .ics
                      </button>
                      {plan.status === 'confirmed' ? (
                        <button
                          type="button"
                          className="inline-flex items-center justify-center rounded-lg bg-red-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-60"
                          onClick={() => handleCancelPlan(plan)}
                          disabled={isCancelBusy}
                        >
                          {isCancelBusy ? 'Canceling...' : 'Cancel plan'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
        {notice ? (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-700">
            {notice}
          </div>
        ) : null}

        {error ? (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        ) : null}

        {hasSnapshot || suggestions.length > 0 || matchesError ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-slate-600">
                {hasSnapshot
                  ? 'Ready to see how your profile pairs?'
                  : 'Save a snapshot to unlock tailored matches.'}
              </p>
              <button
                type="button"
                className="inline-flex items-center justify-center rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                onClick={seeMatches}
                disabled={!hasSnapshot || matchesBusy || snapshotLoading}
              >
                {matchesBusy ? 'Loading matches...' : 'See Matches'}
              </button>
            </div>
            {matchesError ? (
              <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700">
                {matchesError}
              </div>
            ) : null}
            {suggestions.length ? (
              <div className="mt-4 grid gap-4">
                {suggestions.map((suggestion) => {
                  const openers = openersById[suggestion.id] ?? [];
                  const intro = introDraftsById[suggestion.id];
                  const hasIntro = Boolean(intro);
                  const dateIdeaTiming = intro
                    ? [intro.plan.day, intro.plan.window]
                        .map((value) => (value ?? '').toString().trim())
                        .filter((value) => value.length > 0)
                        .join(' • ') || 'Timing TBD'
                    : '';
                  const dateIdeaDetails = intro
                    ? [intro.plan.vibe, intro.plan.area]
                        .map((value) => (value ?? '').toString().trim())
                        .filter((value) => value.length > 0)
                      .join(' • ') || 'Details pending'
                    : '';
                  const chat = suggestion.chat ?? null;
                  const chatMessages = chatMessagesById[suggestion.id] ?? [];
                  const chatInput = chatInputById[suggestion.id] ?? '';
                  const chatError = chatErrorById[suggestion.id] ?? null;
                  const isChatLoading = chatLoadingId === suggestion.id;
                  const isChatBusy = chatBusyId === suggestion.id;
                  const isChatSendBusy = chatSendBusyId === suggestion.id;
                  const chatStatus = (() => {
                    if (!chat) {
                      return 'Draft an intro so the concierge can introduce you.';
                    }
                    if (chat.canChat) {
                      return 'Chat unlocked — say hello!';
                    }
                    if (chat.youConfirmed && !chat.themConfirmed) {
                      return 'Waiting for them to confirm.';
                    }
                    if (!chat.youConfirmed && chat.themConfirmed) {
                      return 'They are ready — confirm to open chat.';
                    }
                    if (!chat.youConfirmed) {
                      return 'Confirm to request a chat.';
                    }
                    return 'Waiting for confirmation.';
                  })();
                  const lastChatMessageLabel = chat?.lastMessage
                    ? formatLocalDateTime(chat.lastMessage.createdAt)
                    : null;
                  const distance =
                    formatDistance(suggestion.distance_km) ?? `${suggestion.distance_km} km away`;
                  return (
                    <div
                      key={suggestion.id}
                      className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-base font-semibold text-slate-900">
                            {suggestion.name} - {suggestion.age}
                          </p>
                          <p className="text-xs text-slate-500">{distance}</p>
                        </div>
                        <div className="text-right">
                          <div className="text-2xl font-semibold text-indigo-600">
                            {suggestion.score}
                          </div>
                          <div className="text-xs font-medium uppercase tracking-wide text-slate-500">
                            Match score
                          </div>
                        </div>
                      </div>
                      <p className="text-sm leading-6 text-slate-700">{suggestion.brief}</p>
                      <div className="flex flex-wrap gap-3">
                        <button
                          type="button"
                          className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
                          onClick={() => handleOpeners(suggestion)}
                          disabled={matchesBusy || openersLoadingId === suggestion.id}
                        >
                          {openersLoadingId === suggestion.id ? 'Loading...' : 'Get 3 Openers'}
                        </button>
                        <button
                          type="button"
                          className="inline-flex items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-60"
                          onClick={() => handleDateIdea(suggestion)}
                          disabled={
                            matchesBusy ||
                            dateIdeaLoadingId === suggestion.id ||
                            introLoadingId === suggestion.id
                          }
                        >
                          {dateIdeaLoadingId === suggestion.id
                            ? 'Finding idea...'
                            : hasIntro
                            ? 'Refresh Date Idea'
                            : 'Spark Date Idea'}
                        </button>
                        <button
                          type="button"
                          className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
                          onClick={() => handleIntroDraft(suggestion)}
                          disabled={
                            matchesBusy ||
                            introLoadingId === suggestion.id ||
                            dateIdeaLoadingId === suggestion.id
                          }
                        >
                          {introLoadingId === suggestion.id
                            ? 'Drafting...'
                            : hasIntro
                            ? 'Refresh Intro Draft'
                            : 'Draft Intro'}
                        </button>
                      </div>
                      {openers.length ? (
                        <div className="space-y-2">
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Openers
                          </p>
                          <ul className="space-y-2">
                            {openers.map((opener, index) => (
                              <li
                                key={index}
                                className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700"
                              >
                                {opener}
                              </li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                      {intro ? (
                        <div className="space-y-2">
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                            Date Idea & Intro
                          </p>
                          <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
                            <p className="font-medium text-slate-800">Date idea</p>
                            <p className="mt-1 text-slate-600">{dateIdeaTiming}</p>
                            <p className="text-sm text-slate-600">{dateIdeaDetails}</p>
                            <p className="mt-2 text-sm text-slate-600">
                              Suggested opener: {intro.opener}
                            </p>
                          </div>
                        </div>
                      ) : null}
                      <div className="space-y-2">
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                          Chat
                        </p>
                        <div className="space-y-3 rounded-lg border border-slate-200 bg-white px-3 py-3 text-sm text-slate-700">
                          <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                            <div>
                              <p className="font-medium text-slate-800">Chat readiness</p>
                              <p className="text-sm text-slate-600">{chatStatus}</p>
                            </div>
                            {lastChatMessageLabel ? (
                              <span className="text-xs text-slate-500 sm:text-right">
                                Last message {lastChatMessageLabel}
                              </span>
                            ) : null}
                          </div>
                          {chatError ? (
                            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                              {chatError}
                            </div>
                          ) : null}
                          <div className="flex flex-wrap items-center gap-3">
                            {!chat ? (
                              <>
                                <button
                                  type="button"
                                  className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
                                  onClick={() => handleChatConsent(suggestion, true)}
                                  disabled={isChatBusy}
                                >
                                  Confirm chat
                                </button>
                                <span className="text-sm text-slate-500">
                                  Draft an intro and ask the concierge to introduce you. We'll open chat once both of you confirm.
                                </span>
                              </>
                            ) : (
                              <>
                                {!chat.youConfirmed && (
                                  <button
                                    type="button"
                                    className="inline-flex items-center justify-center rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60"
                                    onClick={() => handleChatConsent(suggestion, true)}
                                    disabled={isChatBusy}
                                  >
                                    {isChatBusy ? 'Saving...' : 'Confirm chat'}
                                  </button>
                                )}
                                {chat.youConfirmed && !chat.canChat && (
                                  <button
                                    type="button"
                                    className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-slate-400 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
                                    onClick={() => handleChatConsent(suggestion, false)}
                                    disabled={isChatBusy}
                                  >
                                    {isChatBusy ? 'Updating...' : 'Cancel request'}
                                  </button>
                                )}
                                {chat.canChat ? (
                                  <button
                                    type="button"
                                    className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:border-slate-400 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
                                    onClick={() => loadChatMessages(suggestion, { force: true })}
                                    disabled={isChatLoading}
                                  >
                                    {isChatLoading ? 'Refreshing...' : 'Refresh chat'}
                                  </button>
                                ) : null}
                              </>
                            )}
                          </div>
                          {chat?.canChat ? (
                            <div className="space-y-3">
                              <div className="max-h-56 overflow-y-auto rounded-md border border-slate-200 bg-slate-50 p-3">
                                {isChatLoading ? (
                                  <p className="text-sm text-slate-500">Loading messages...</p>
                                ) : chatMessages.length ? (
                                  chatMessages.map((message) => {
                                    const alignmentClass = message.isYou ? 'justify-end' : 'justify-start';
                                    const bubbleClass = message.isYou
                                      ? 'bg-indigo-600 text-white'
                                      : 'bg-white text-slate-800 border border-slate-200';
                                    return (
                                      <div
                                        key={message.id}
                                        className={`mb-2 flex ${alignmentClass}`}
                                      >
                                        <div
                                          className={`max-w-[80%] rounded-lg px-3 py-2 text-sm shadow-sm ${bubbleClass}`}
                                        >
                                          <p>{message.body}</p>
                                          <span className="mt-1 block text-[11px] opacity-70">
                                            {formatLocalDateTime(message.createdAt)}
                                          </span>
                                        </div>
                                      </div>
                                    );
                                  })
                                ) : (
                                  <p className="text-sm text-slate-500">
                                    No messages yet. Say hello to get things started.
                                  </p>
                                )}
                              </div>
                              <div className="flex gap-2">
                                <input
                                  type="text"
                                  className="flex-1 rounded-md border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200 disabled:cursor-not-allowed disabled:opacity-60"
                                  placeholder="Send a quick hello"
                                  value={chatInput}
                                  onChange={(event) =>
                                    setChatInputById((prev) => ({
                                      ...prev,
                                      [suggestion.id]: event.target.value,
                                    }))
                                  }
                                  onKeyDown={(event) => {
                                    if (event.key === 'Enter' && !event.shiftKey) {
                                      event.preventDefault();
                                      void handleChatSend(suggestion);
                                    }
                                  }}
                                  disabled={isChatSendBusy}
                                />
                                <button
                                  type="button"
                                  className="inline-flex items-center justify-center rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
                                  onClick={() => void handleChatSend(suggestion)}
                                  disabled={isChatSendBusy || !chatInput.trim()}
                                >
                                  {isChatSendBusy ? 'Sending...' : 'Send'}
                                </button>
                              </div>
                              <p className="text-xs text-slate-500">Work talk is fine - job solicitation isn't.</p>
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="pointer-events-none h-[80vh] sm:h-[70vh] md:h-[60vh]" />
      </main>
      <JobSolicitationModal
        open={guardrailOpen}
        message={guardrailMessage ?? undefined}
        onCancel={() => {
          setGuardrailOpen(false);
          setGuardrailSignalId(null);
          setGuardrailMessage(null);
        }}
        onEdit={() => {
          setGuardrailOpen(false);
          setGuardrailSignalId(null);
          setGuardrailMessage(null);
        }}
        onDispute={
          guardrailSignalId
            ? async () => {
                if (guardrailBusy) return;
                setGuardrailBusy(true);
                try {
                  await submitSafetySignalFeedback(guardrailSignalId);
                  setGuardrailOpen(false);
                  setGuardrailSignalId(null);
                  setGuardrailMessage(null);
                } catch (err) {
                  console.error("signal feedback failed", err);
                } finally {
                  setGuardrailBusy(false);
                }
              }
            : undefined
        }
        disputeBusy={guardrailBusy}
      />
    </div>
  );
}
