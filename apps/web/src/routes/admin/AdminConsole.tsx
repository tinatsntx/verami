import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

import { API, HttpError, getJSON, postJSON } from '../../api/http';
import { clearLocalIntakeDraft, clearLocalIntakeStatus } from '../../api/intakeStorage';
import { useAuthSession } from '../../hooks/useAuthSession';
import { ensureBackendToken } from '../../lib/authClient';
import { TEXAS_LAUNCH_REGION_KEY, TEXAS_LAUNCH_REGION_NAME } from '../../lib/launchRegion';
import { ModerationQueuePanel, PilotControlsPanel, TrustStatusPanel } from './Phase2Panels';

type Verification = {
  id: string;
  userId: string | null;
  status: string;
  reason?: string | null;
  submittedAt: string;
  lastActionBy?: string | null;
  notes?: string | null;
};

type Dispute = {
  id: string;
  userId: string | null;
  counterpartyId: string | null;
  type?: string | null;
  severity?: number | null;
  state: string;
  slaDue?: string | null;
  resolutionSummary?: string | null;
};

type AiFlag = {
  id: string;
  objectType?: string | null;
  objectId?: string | null;
  riskScore?: number | null;
  label?: string | null;
  explanation?: string | null;
  requiresHuman: boolean;
  status?: string | null;
  createdAt: string;
};

type PendingSelfie = {
  id: string;
  email: string | null;
  selfieUploadedAt: string | null;
  selfieStatus: string;
  selfieReviewReason: string | null;
  selfieLastCheckedAt: string | null;
};

type UserSummary = {
  id: string;
  email: string | null;
  verified: boolean;
  verifiedAt: string | null;
  phone?: string | null;
  phoneNumber?: string | null;
  phoneVerified: boolean;
  phoneVerifiedAt: string | null;
  selfieStatus: string | null;
  selfieUploadedAt: string | null;
  verificationLevel?: number | null;
  planStatus: string | null;
  membershipStatus?: string | null;
  membershipSource?: string | null;
  membershipActiveUntil?: string | null;
  createdAt: string;
};

type MembershipTierOption = 'FREE' | 'MEMBER' | 'FOUNDING';

const ACTIVE_PLAN_STATUSES = new Set(['active_paid', 'active_trial']);

const deriveUserTier = (user: UserSummary): MembershipTierOption => {
  const hasCredit = Boolean(
    user.membershipActiveUntil && new Date(user.membershipActiveUntil) > new Date(),
  );
  const hasActivePlan = ACTIVE_PLAN_STATUSES.has((user.planStatus ?? 'inactive').toLowerCase());
  if (!hasCredit && !hasActivePlan) {
    return 'FREE';
  }
  if ((user.membershipSource ?? '').toUpperCase() === 'FOUNDING') {
    return 'FOUNDING';
  }
  return 'MEMBER';
};

type PilotKpiMetrics = {
  totalSignupsInPilot: number;
  verifiedWAUInPilot: number;
  reportsPer100WAU: number | null;
  medianViableProfilesCount: number | null;
};

type PilotKpiDaily = {
  date: string;
  metrics: PilotKpiMetrics;
};

type PilotStatus = {
  regionKey: string;
  name: string;
  mode: 'WAITLIST_ONLY' | 'INVITE_ONLY' | 'PUBLIC';
  inviteRequired: boolean;
  radiusMiles: number;
  centerLat: number;
  centerLng: number;
  pilotCities: string[];
  zipPrefixes: string[];
  autoPromoteEnabled: boolean;
  promoteCriteria: {
    verifiedWauThreshold?: number;
    maxReportsPer100Wau?: number;
    minConsecutiveDays?: number;
  } | null;
  kpis: {
    daily: PilotKpiDaily[];
    latest: PilotKpiDaily | null;
  };
  eligibleForPublic: boolean;
  consecutiveDays: number;
  criteria: {
    verifiedWauThreshold: number;
    maxReportsPer100Wau: number;
    minConsecutiveDays: number;
  };
};

type PilotRegionSummary = {
  regionKey: string;
  name: string;
  mode: 'WAITLIST_ONLY' | 'INVITE_ONLY' | 'PUBLIC';
  radiusMiles: number;
  centerLat: number;
  centerLng: number;
  pilotCities: string[];
  zipPrefixes: string[];
  autoPromoteEnabled: boolean;
  promoteCriteria: {
    verifiedWauThreshold?: number;
    maxReportsPer100Wau?: number;
    minConsecutiveDays?: number;
  } | null;
  updatedAt: string;
};

type InviteResult = {
  inviteToken: string;
  inviteUrl: string;
  qrPayload?: string;
};

type ReferralMetrics = {
  regionKey: string;
  config: {
    foundingMonths: number;
    referralMonths: number;
    annualReferralCap: number;
    minActiveDays: number;
    minMessages: number;
  };
  counts: {
    pending: number;
    accepted: number;
    qualified: number;
    revoked: number;
  };
  credits: {
    totalMonths: number;
  };
  acceptedUsers: number;
};

type LoadState = 'idle' | 'loading' | 'error';
type DeleteState = 'idle' | 'working' | 'done' | 'error';

type AdminBase = '/api/admin' | '/admin';

const ADMIN_BASES: AdminBase[] = ['/api/admin', '/admin'];

async function blobToDataUrl(blob: Blob): Promise<string> {
  return await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('preview_decode_failed'));
    reader.readAsDataURL(blob);
  });
}

async function requestAdmin<T>(
  path: string,
  options: { method?: 'GET' | 'POST'; body?: unknown } = {},
  preferredBase?: AdminBase | null,
): Promise<{ data: T; base: AdminBase }> {
  const bases = preferredBase ? [preferredBase] : ADMIN_BASES;
  let lastError: unknown;
  let authError: unknown;

  for (const base of bases) {
    try {
      if (options.method === 'POST') {
        const data = await postJSON<T>(`${base}${path}`, options.body ?? {});
        return { data, base };
      }
      const data = await getJSON<T>(`${base}${path}`);
      return { data, base };
    } catch (error) {
      if (error instanceof HttpError) {
        if (error.response.status === 404 && !preferredBase) {
          lastError = error;
          continue;
        }
        if ((error.response.status === 401 || error.response.status === 403) && !preferredBase) {
          authError = authError ?? Object.assign(error, { adminBase: base });
          lastError = error;
          continue;
        }
      }
      lastError = error;
      if (preferredBase) {
        break;
      }
    }
  }

  throw authError ?? lastError ?? new Error('Admin API not available');
}

const Card: React.FC<{ title: string; children: React.ReactNode; description?: string }> = ({
  title,
  description,
  children,
}) => (
  <div className="admin-card">
    <div className="admin-card__header">
      <h3>{title}</h3>
      {description ? <p className="admin-card__desc">{description}</p> : null}
    </div>
    {children}
  </div>
);

export const AdminConsole: React.FC = () => {
  const [tab, setTab] = useState<
    'verifications' | 'disputes' | 'flags' | 'selfies' | 'users' | 'pilot' | 'referrals' | 'moderation' | 'trust'
  >('verifications');
  const [adminBase, setAdminBase] = useState<AdminBase | null>(null);

  const { session: authSession } = useAuthSession();
  const [verifications, setVerifications] = useState<Verification[]>([]);
  const [disputes, setDisputes] = useState<Dispute[]>([]);
  const [flags, setFlags] = useState<AiFlag[]>([]);
  const [selfies, setSelfies] = useState<PendingSelfie[]>([]);
  const [selfieScope, setSelfieScope] = useState<'pending' | 'reviewed'>('pending');
  const [selfiePreviews, setSelfiePreviews] = useState<Record<string, string>>({});
  const [selfiePreviewErrors, setSelfiePreviewErrors] = useState<Record<string, string>>({});
  const selfiePreviewRef = useRef<Record<string, string>>({});
  const [users, setUsers] = useState<UserSummary[]>([]);
  const [planTierByUser, setPlanTierByUser] = useState<Record<string, MembershipTierOption>>({});
  const [planMonthsByUser, setPlanMonthsByUser] = useState<Record<string, string>>({});
  const [planBusyByUser, setPlanBusyByUser] = useState<Record<string, boolean>>({});
  const [userQuery, setUserQuery] = useState('');
  const [userState, setUserState] = useState<LoadState>('idle');
  const [userError, setUserError] = useState<string | null>(null);
  const [deleteEmail, setDeleteEmail] = useState('');
  const [deleteState, setDeleteState] = useState<DeleteState>('idle');
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [resetState, setResetState] = useState<DeleteState>('idle');
  const [resetError, setResetError] = useState<string | null>(null);

  const [state, setState] = useState<LoadState>('idle');
  const [error, setError] = useState<string | null>(null);

  const [pilotState, setPilotState] = useState<LoadState>('idle');
  const [pilotError, setPilotError] = useState<string | null>(null);
  const [pilotRegions, setPilotRegions] = useState<PilotRegionSummary[]>([]);
  const [selectedPilotRegionKey, setSelectedPilotRegionKey] = useState(TEXAS_LAUNCH_REGION_KEY);
  const [pilotStatus, setPilotStatus] = useState<PilotStatus | null>(null);
  const [pilotRegionSaveState, setPilotRegionSaveState] = useState<LoadState>('idle');
  const [pilotRegionSaveError, setPilotRegionSaveError] = useState<string | null>(null);
  const [pilotRegionForm, setPilotRegionForm] = useState({
    regionKey: TEXAS_LAUNCH_REGION_KEY,
    name: TEXAS_LAUNCH_REGION_NAME,
    centerLat: '31.0000',
    centerLng: '-99.9000',
    radiusMiles: '450',
    pilotCitiesCsv: '',
    zipPrefixesCsv: '',
  });
  const [pilotInviteResult, setPilotInviteResult] = useState<InviteResult | null>(null);
  const [pilotInviteError, setPilotInviteError] = useState<string | null>(null);
  const [pilotInviteBusy, setPilotInviteBusy] = useState(false);
  const [pilotCampaignName, setPilotCampaignName] = useState('Texas Pilot');
  const [pilotCampaignSource, setPilotCampaignSource] = useState<'qr' | 'partner' | 'manual'>('qr');
  const [pilotCampaignMaxUses, setPilotCampaignMaxUses] = useState('25');
  const [pilotCampaignInviteUses, setPilotCampaignInviteUses] = useState('1');
  const [pilotCampaignExpires, setPilotCampaignExpires] = useState('');

  const [referralState, setReferralState] = useState<LoadState>('idle');
  const [referralError, setReferralError] = useState<string | null>(null);
  const [referralMetrics, setReferralMetrics] = useState<ReferralMetrics | null>(null);
  const [referralConfigForm, setReferralConfigForm] = useState({
    foundingMonths: '',
    referralMonths: '',
    annualReferralCap: '',
    minActiveDays: '',
    minMessages: '',
  });

  const clearLocalIntakeCaches = useCallback(
    (email?: string | null, userId?: string | null) => {
      const currentId = authSession?.user?.id ?? null;
      const currentEmail = authSession?.user?.email?.toLowerCase() ?? null;
      const normalizedEmail = email?.toLowerCase() ?? null;
      const isMatch =
        (currentId && userId && currentId === userId) ||
        (currentEmail && normalizedEmail && currentEmail === normalizedEmail);
      if (!isMatch) {
        return;
      }
      if (currentId) {
        clearLocalIntakeStatus(currentId, null);
        clearLocalIntakeDraft(currentId, null);
      }
      if (currentEmail) {
        clearLocalIntakeStatus(null, currentEmail);
        clearLocalIntakeDraft(null, currentEmail);
      }
    },
    [authSession],
  );

  const parseOptionalInt = useCallback((value: string): number | null => {
    const parsed = Number.parseInt(value.trim(), 10);
    return Number.isFinite(parsed) ? parsed : null;
  }, []);

  const parseRequiredFloat = useCallback((value: string): number | null => {
    const parsed = Number.parseFloat(value.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }, []);

  const splitCsv = useCallback((value: string): string[] => {
    const deduped = new Set<string>();
    value
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0)
      .forEach((entry) => deduped.add(entry));
    return Array.from(deduped);
  }, []);

  const load = useCallback(async () => {
    setState('loading');
    setError(null);
    try {
      const baseResponse = await requestAdmin<{ items: PendingSelfie[] }>(
        '/selfies/pending',
        {},
        adminBase,
      );
      const activeBase = adminBase ?? baseResponse.base;
      if (!adminBase) {
        setAdminBase(baseResponse.base);
      }

      let selfieResponse = baseResponse;
      if (selfieScope === 'reviewed') {
        try {
          selfieResponse = await requestAdmin<{ items: PendingSelfie[] }>(
            '/selfies/recent',
            {},
            activeBase,
          );
        } catch (error) {
          if (error instanceof HttpError && error.response.status === 404) {
            selfieResponse = { data: { items: [] }, base: activeBase as AdminBase };
          } else {
            throw error;
          }
        }
      }

      setSelfies(selfieResponse.data.items);

      const resolveOptional = async <T,>(path: string, fallback: T) => {
        try {
          const response = await requestAdmin<T>(path, {}, activeBase);
          return response.data;
        } catch (error) {
          if (error instanceof HttpError && error.response.status === 404) {
            return fallback;
          }
          throw error;
        }
      };

      const [v, d, f] = await Promise.all([
        resolveOptional<{ items: Verification[] }>('/verifications', { items: [] }),
        resolveOptional<{ items: Dispute[] }>('/disputes', { items: [] }),
        resolveOptional<{ items: AiFlag[] }>('/ai-flags', { items: [] }),
      ]);

      setVerifications(v.items);
      setDisputes(d.items);
      setFlags(f.items);
      setState('idle');
    } catch (err) {
      console.error(err);
      if (!adminBase && err && typeof err === 'object' && 'adminBase' in err) {
        const base = (err as { adminBase?: AdminBase }).adminBase;
        if (base) {
          setAdminBase(base);
        }
      }
      if (err instanceof HttpError) {
        if (err.response.status === 401) {
          setError('Admin access required. Sign in with an admin account.');
        } else if (err.response.status === 403) {
          setError('Admin permissions required for this account.');
        } else if (err.response.status === 404) {
          setError('Admin API not available for this environment.');
        } else {
          setError(`Admin request failed (${err.response.status}).`);
        }
      } else {
        setError((err as Error).message);
      }
      setState('error');
    }
  }, [adminBase, selfieScope]);

  const loadUsers = useCallback(
    async (queryOverride?: string) => {
      setUserState('loading');
      setUserError(null);
      try {
        const query = (queryOverride ?? userQuery).trim();
        const params = new URLSearchParams();
        if (query) {
          params.set('query', query);
        }
        params.set('limit', '50');
        const path = params.toString() ? `/users?${params.toString()}` : '/users';
        const response = await requestAdmin<{ items: UserSummary[] }>(path, {}, adminBase);
        if (!adminBase) {
          setAdminBase(response.base);
        }
        setUsers(response.data.items);
        setUserState('idle');
      } catch (err) {
        console.error(err);
        if (err instanceof HttpError) {
          setUserError(`User search failed (${err.response.status}).`);
        } else {
          setUserError((err as Error).message);
        }
        setUserState('error');
      }
    },
    [adminBase, userQuery],
  );

  const pilotRegionKey = selectedPilotRegionKey.trim().toLowerCase() || TEXAS_LAUNCH_REGION_KEY;

  const syncPilotRegionForm = useCallback((pilot: PilotStatus) => {
    setPilotRegionForm({
      regionKey: pilot.regionKey,
      name: pilot.name,
      centerLat: pilot.centerLat.toString(),
      centerLng: pilot.centerLng.toString(),
      radiusMiles: pilot.radiusMiles.toString(),
      pilotCitiesCsv: pilot.pilotCities.join(', '),
      zipPrefixesCsv: pilot.zipPrefixes.join(', '),
    });
  }, []);

  const loadPilot = useCallback(
    async (regionKeyOverride?: string) => {
      setPilotState('loading');
      setPilotError(null);
      try {
        const regionsResponse = await requestAdmin<{ items: PilotRegionSummary[] }>(
          '/pilot/regions',
          {},
          adminBase,
        );
        const activeBase = adminBase ?? regionsResponse.base;
        if (!adminBase) {
          setAdminBase(regionsResponse.base);
        }
        const regions = regionsResponse.data.items;
        setPilotRegions(regions);

        let targetRegionKey = (regionKeyOverride ?? pilotRegionKey).trim().toLowerCase();
        if (!regions.some((region) => region.regionKey === targetRegionKey) && regions.length) {
          targetRegionKey = regions[0].regionKey;
        }

        const response = await requestAdmin<PilotStatus>(
          `/pilot/${targetRegionKey}`,
          {},
          activeBase,
        );
        setPilotStatus(response.data);
        setSelectedPilotRegionKey(response.data.regionKey);
        syncPilotRegionForm(response.data);
        setPilotState('idle');
      } catch (err) {
        console.error(err);
        if (err instanceof HttpError) {
          setPilotError(`Pilot status failed (${err.response.status}).`);
        } else {
          setPilotError((err as Error).message);
        }
        setPilotState('error');
      }
    },
    [adminBase, pilotRegionKey, syncPilotRegionForm],
  );

  const updatePilotMode = useCallback(
    async (mode: PilotStatus['mode']) => {
      if (!pilotStatus) {
        return;
      }
      setPilotState('loading');
      setPilotError(null);
      try {
        await requestAdmin(
          `/pilot/${pilotRegionKey}/mode`,
          {
            method: 'POST',
            body: { mode, autoPromoteEnabled: pilotStatus.autoPromoteEnabled },
          },
          adminBase,
        );
        await loadPilot();
      } catch (err) {
        console.error(err);
        if (err instanceof HttpError) {
          setPilotError(`Mode update failed (${err.response.status}).`);
        } else {
          setPilotError((err as Error).message);
        }
        setPilotState('error');
      }
    },
    [adminBase, loadPilot, pilotRegionKey, pilotStatus],
  );

  const toggleAutoPromote = useCallback(
    async (enabled: boolean) => {
      if (!pilotStatus) {
        return;
      }
      setPilotState('loading');
      setPilotError(null);
      try {
        await requestAdmin(
          `/pilot/${pilotRegionKey}/mode`,
          {
            method: 'POST',
            body: { mode: pilotStatus.mode, autoPromoteEnabled: enabled },
          },
          adminBase,
        );
        await loadPilot();
      } catch (err) {
        console.error(err);
        if (err instanceof HttpError) {
          setPilotError(`Auto-promote update failed (${err.response.status}).`);
        } else {
          setPilotError((err as Error).message);
        }
        setPilotState('error');
      }
    },
    [adminBase, loadPilot, pilotRegionKey, pilotStatus],
  );

  const savePilotRegion = useCallback(async () => {
    const normalizedRegionKey = pilotRegionForm.regionKey.trim().toLowerCase();
    if (!normalizedRegionKey) {
      setPilotRegionSaveError('Region key is required.');
      setPilotRegionSaveState('error');
      return;
    }
    const centerLat = parseRequiredFloat(pilotRegionForm.centerLat);
    const centerLng = parseRequiredFloat(pilotRegionForm.centerLng);
    const radiusMiles = parseRequiredFloat(pilotRegionForm.radiusMiles);
    if (centerLat == null || centerLng == null || radiusMiles == null) {
      setPilotRegionSaveError('Center latitude, longitude, and radius are required.');
      setPilotRegionSaveState('error');
      return;
    }

    setPilotRegionSaveState('loading');
    setPilotRegionSaveError(null);
    try {
      const payload = {
        regionKey: normalizedRegionKey,
        name: pilotRegionForm.name.trim() || normalizedRegionKey.toUpperCase(),
        centerLat,
        centerLng,
        radiusMiles,
        pilotCities: splitCsv(pilotRegionForm.pilotCitiesCsv),
        zipPrefixes: splitCsv(pilotRegionForm.zipPrefixesCsv),
      };
      const response = await requestAdmin<{ ok: true }>(
        '/pilot/regions',
        { method: 'POST', body: payload },
        adminBase,
      );
      if (!adminBase) {
        setAdminBase(response.base);
      }
      await loadPilot(normalizedRegionKey);
      setPilotRegionSaveState('idle');
    } catch (err) {
      console.error(err);
      if (err instanceof HttpError) {
        setPilotRegionSaveError(`Region save failed (${err.response.status}).`);
      } else {
        setPilotRegionSaveError((err as Error).message);
      }
      setPilotRegionSaveState('error');
    }
  }, [adminBase, loadPilot, parseRequiredFloat, pilotRegionForm, splitCsv]);

  const createPilotCampaign = useCallback(async () => {
    setPilotInviteBusy(true);
    setPilotInviteError(null);
    setPilotInviteResult(null);
    const fallbackCampaignName = pilotStatus?.name?.trim().length
      ? `${pilotStatus.name.trim()} Pilot`
      : `${pilotRegionKey.toUpperCase()} Pilot`;
    const payload = {
      name: pilotCampaignName.trim() || fallbackCampaignName,
      source: pilotCampaignSource,
      maxUses: parseOptionalInt(pilotCampaignMaxUses),
      inviteMaxUses: parseOptionalInt(pilotCampaignInviteUses),
      expiresAt: pilotCampaignExpires.trim() || null,
    };
    try {
      const response = await requestAdmin<InviteResult>(
        '/invites/campaigns',
        { method: 'POST', body: payload },
        adminBase,
      );
      if (!adminBase) {
        setAdminBase(response.base);
      }
      setPilotInviteResult(response.data);
      setPilotInviteBusy(false);
    } catch (err) {
      console.error(err);
      if (err instanceof HttpError) {
        setPilotInviteError(`Invite generation failed (${err.response.status}).`);
      } else {
        setPilotInviteError((err as Error).message);
      }
      setPilotInviteBusy(false);
    }
  }, [
    adminBase,
    parseOptionalInt,
    pilotCampaignExpires,
    pilotCampaignInviteUses,
    pilotCampaignMaxUses,
    pilotCampaignName,
    pilotCampaignSource,
    pilotRegionKey,
    pilotStatus,
  ]);

  const loadReferrals = useCallback(async () => {
    setReferralState('loading');
    setReferralError(null);
    try {
      const response = await requestAdmin<ReferralMetrics>(
        `/referrals/metrics?region=${pilotRegionKey}`,
        {},
        adminBase,
      );
      if (!adminBase) {
        setAdminBase(response.base);
      }
      setReferralMetrics(response.data);
      setReferralConfigForm({
        foundingMonths: response.data.config.foundingMonths.toString(),
        referralMonths: response.data.config.referralMonths.toString(),
        annualReferralCap: response.data.config.annualReferralCap.toString(),
        minActiveDays: response.data.config.minActiveDays.toString(),
        minMessages: response.data.config.minMessages.toString(),
      });
      setReferralState('idle');
    } catch (err) {
      console.error(err);
      if (err instanceof HttpError) {
        setReferralError(`Referral metrics failed (${err.response.status}).`);
      } else {
        setReferralError((err as Error).message);
      }
      setReferralState('error');
    }
  }, [adminBase, pilotRegionKey]);

  const saveReferralConfig = useCallback(async () => {
    if (!referralMetrics) {
      return;
    }
    setReferralState('loading');
    setReferralError(null);
    try {
      const payload: Record<string, number> = {};
      const foundingMonths = parseOptionalInt(referralConfigForm.foundingMonths);
      const referralMonths = parseOptionalInt(referralConfigForm.referralMonths);
      const annualReferralCap = parseOptionalInt(referralConfigForm.annualReferralCap);
      const minActiveDays = parseOptionalInt(referralConfigForm.minActiveDays);
      const minMessages = parseOptionalInt(referralConfigForm.minMessages);

      if (foundingMonths !== null) payload.foundingMonths = foundingMonths;
      if (referralMonths !== null) payload.referralMonths = referralMonths;
      if (annualReferralCap !== null) payload.annualReferralCap = annualReferralCap;
      if (minActiveDays !== null) payload.minActiveDays = minActiveDays;
      if (minMessages !== null) payload.minMessages = minMessages;

      await requestAdmin('/referrals/config', { method: 'POST', body: payload }, adminBase);
      await loadReferrals();
    } catch (err) {
      console.error(err);
      if (err instanceof HttpError) {
        setReferralError(`Referral config update failed (${err.response.status}).`);
      } else {
        setReferralError((err as Error).message);
      }
      setReferralState('error');
    }
  }, [adminBase, loadReferrals, parseOptionalInt, referralConfigForm, referralMetrics]);

  const handleUserSearch = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      void loadUsers();
    },
    [loadUsers],
  );

  const handleUserClear = useCallback(() => {
    setUserQuery('');
    void loadUsers('');
  }, [loadUsers]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (tab !== 'users') {
      return;
    }
    void loadUsers();
  }, [tab, loadUsers]);

  useEffect(() => {
    if (!users.length) {
      return;
    }
    setPlanTierByUser((prev) => {
      const next = { ...prev };
      for (const user of users) {
        if (!next[user.id]) {
          next[user.id] = deriveUserTier(user);
        }
      }
      return next;
    });
    setPlanMonthsByUser((prev) => {
      const next = { ...prev };
      for (const user of users) {
        if (!next[user.id]) {
          next[user.id] = '0';
        }
      }
      return next;
    });
  }, [users]);

  useEffect(() => {
    if (tab !== 'pilot') {
      return;
    }
    void loadPilot();
  }, [tab, loadPilot]);

  useEffect(() => {
    if (tab !== 'referrals') {
      return;
    }
    void loadReferrals();
  }, [tab, loadReferrals]);

  useEffect(() => {
    const activeIds = new Set(selfies.map((item) => item.id));
    setSelfiePreviews((prev) => {
      let changed = false;
      const next: Record<string, string> = {};
      for (const [id, url] of Object.entries(prev)) {
        if (activeIds.has(id)) {
          next[id] = url;
        } else {
          if (url.startsWith('blob:')) {
            URL.revokeObjectURL(url);
          }
          changed = true;
        }
      }
      if (changed) {
        selfiePreviewRef.current = next;
        return next;
      }
      return prev;
    });
    setSelfiePreviewErrors((prev) => {
      let changed = false;
      const next: Record<string, string> = {};
      for (const [id, message] of Object.entries(prev)) {
        if (activeIds.has(id)) {
          next[id] = message;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [selfies]);

  useEffect(() => {
    if (!adminBase || !selfies.length) {
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    const loadPreviews = async () => {
      const token = await ensureBackendToken();
      if (!token || cancelled) {
        return;
      }

      const missing = selfies.filter((item) => !selfiePreviews[item.id]);
      if (!missing.length) {
        return;
      }

      await Promise.all(
        missing.map(async (item) => {
          try {
            const previewHosts = [API];
            let response: Response | null = null;
            for (const host of previewHosts) {
              const candidate = await fetch(`${host}${adminBase}/selfies/${item.id}`, {
                method: 'GET',
                headers: {
                  Authorization: `Bearer ${token}`,
                },
                credentials: 'include',
                signal: controller.signal,
              });
              if (candidate.ok) {
                response = candidate;
                break;
              }
            }
            if (!response?.ok) {
              throw new Error('Selfie preview unavailable.');
            }

            const contentType = response.headers.get('Content-Type') ?? '';
            let url: string | null = null;
            if (contentType.includes('application/json')) {
              const data = (await response.json()) as { url?: string };
              if (typeof data?.url === 'string' && data.url.length) {
                // Backward compatibility path while legacy APIs still return URL payloads.
                const remote = await fetch(data.url, { method: 'GET', signal: controller.signal });
                if (!remote.ok) {
                  throw new Error('Selfie preview unavailable.');
                }
                const blob = await remote.blob();
                if (cancelled) {
                  return;
                }
                url = await blobToDataUrl(blob);
              } else {
                throw new Error('Selfie preview unavailable.');
              }
            } else {
              const blob = await response.blob();
              if (cancelled) {
                return;
              }
              url = await blobToDataUrl(blob);
            }

            if (cancelled || !url) {
              return;
            }
            setSelfiePreviews((prev) => {
              if (prev[item.id]) {
                if (url.startsWith('blob:')) {
                  URL.revokeObjectURL(url);
                }
                return prev;
              }
              const next = { ...prev, [item.id]: url };
              selfiePreviewRef.current = next;
              return next;
            });
          } catch (error) {
            if (cancelled) {
              return;
            }
            setSelfiePreviewErrors((prev) => {
              if (prev[item.id]) {
                return prev;
              }
              return { ...prev, [item.id]: 'Preview unavailable' };
            });
          }
        }),
      );
    };

    void loadPreviews();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [adminBase, selfies, selfiePreviews]);

  useEffect(() => {
    return () => {
      Object.values(selfiePreviewRef.current).forEach((url) => {
        if (url.startsWith('blob:')) {
          URL.revokeObjectURL(url);
        }
      });
    };
  }, []);

  const approve = useCallback(
    async (id: string) => {
      const response = await requestAdmin(
        `/verifications/${id}/approve`,
        { method: 'POST' },
        adminBase,
      );
      if (!adminBase) {
        setAdminBase(response.base);
      }
      await load();
    },
    [adminBase, load],
  );

  const deny = useCallback(
    async (id: string) => {
      const response = await requestAdmin(
        `/verifications/${id}/deny`,
        { method: 'POST' },
        adminBase,
      );
      if (!adminBase) {
        setAdminBase(response.base);
      }
      await load();
    },
    [adminBase, load],
  );

  const updateDisputeState = useCallback(
    async (id: string, state: string) => {
      const response = await requestAdmin(
        `/disputes/${id}/update`,
        { method: 'POST', body: { state } },
        adminBase,
      );
      if (!adminBase) {
        setAdminBase(response.base);
      }
      await load();
    },
    [adminBase, load],
  );

  const dismissFlag = useCallback(
    async (id: string) => {
      const response = await requestAdmin(`/ai-flags/${id}/dismiss`, { method: 'POST' }, adminBase);
      if (!adminBase) {
        setAdminBase(response.base);
      }
      await load();
    },
    [adminBase, load],
  );

  const escalateFlag = useCallback(
    async (id: string) => {
      const response = await requestAdmin(
        `/ai-flags/${id}/escalate`,
        { method: 'POST' },
        adminBase,
      );
      if (!adminBase) {
        setAdminBase(response.base);
      }
      await load();
    },
    [adminBase, load],
  );

  const approveSelfie = useCallback(
    async (userId: string) => {
      const response = await requestAdmin(
        `/selfies/${userId}/approve`,
        { method: 'POST' },
        adminBase,
      );
      if (!adminBase) {
        setAdminBase(response.base);
      }
      await load();
    },
    [adminBase, load],
  );

  const rejectSelfie = useCallback(
    async (userId: string) => {
      const response = await requestAdmin(
        `/selfies/${userId}/reject`,
        { method: 'POST' },
        adminBase,
      );
      if (!adminBase) {
        setAdminBase(response.base);
      }
      await load();
    },
    [adminBase, load],
  );

  const deleteUser = useCallback(
    async (userId: string, email: string | null) => {
      const label = email ?? userId;
      const confirmed = window.confirm(
        `Delete user ${label}? This permanently removes their account and intake data.`,
      );
      if (!confirmed) {
        return;
      }
      setUserError(null);
      try {
        const response = await requestAdmin(
          `/users/${userId}/delete`,
          { method: 'POST' },
          adminBase,
        );
        if (!adminBase) {
          setAdminBase(response.base);
        }
        clearLocalIntakeCaches(email, userId);
        await load();
        if (tab === 'users') {
          await loadUsers();
        }
      } catch (err) {
        if (err instanceof HttpError) {
          setUserError(`Delete failed (${err.response.status}).`);
        } else {
          setUserError((err as Error).message);
        }
      }
    },
    [adminBase, clearLocalIntakeCaches, load, loadUsers, tab],
  );

  const resetUser = useCallback(
    async (userId: string, email: string | null) => {
      const label = email ?? userId;
      const confirmed = window.confirm(
        `Reset data for ${label}? This clears intake, selfie, and phone verification but keeps the account.`,
      );
      if (!confirmed) {
        return;
      }
      setUserError(null);
      try {
        const response = await requestAdmin(
          `/users/${userId}/reset`,
          { method: 'POST' },
          adminBase,
        );
        if (!adminBase) {
          setAdminBase(response.base);
        }
        clearLocalIntakeCaches(email, userId);
        await load();
        if (tab === 'users') {
          await loadUsers();
        }
      } catch (err) {
        if (err instanceof HttpError) {
          setUserError(`Reset failed (${err.response.status}).`);
        } else {
          setUserError((err as Error).message);
        }
      }
    },
    [adminBase, clearLocalIntakeCaches, load, loadUsers, tab],
  );

  const applyUserPlan = useCallback(
    async (user: UserSummary) => {
      const selectedTier = planTierByUser[user.id] ?? deriveUserTier(user);
      const rawMonths = (planMonthsByUser[user.id] ?? '0').trim();
      const months = Number.parseInt(rawMonths || '0', 10);
      if (!Number.isFinite(months) || months < 0 || months > 24) {
        setUserError('Complimentary months must be between 0 and 24.');
        return;
      }
      setUserError(null);
      setPlanBusyByUser((prev) => ({ ...prev, [user.id]: true }));
      try {
        const response = await requestAdmin(
          `/users/${user.id}/plan`,
          { method: 'POST', body: { tier: selectedTier, complimentaryMonths: months } },
          adminBase,
        );
        if (!adminBase) {
          setAdminBase(response.base);
        }
        await loadUsers();
        await load();
      } catch (err) {
        if (err instanceof HttpError) {
          setUserError(`Plan update failed (${err.response.status}).`);
        } else {
          setUserError((err as Error).message);
        }
      } finally {
        setPlanBusyByUser((prev) => ({ ...prev, [user.id]: false }));
      }
    },
    [adminBase, load, loadUsers, planMonthsByUser, planTierByUser],
  );

  const deleteByEmail = useCallback(async () => {
    const normalizedEmail = deleteEmail.trim().toLowerCase();
    if (!normalizedEmail) {
      setDeleteError('Enter an email to delete.');
      setDeleteState('error');
      return;
    }
    const confirmed = window.confirm(
      `Delete user ${normalizedEmail}? This permanently removes their account and intake data.`,
    );
    if (!confirmed) {
      return;
    }
    setDeleteState('working');
    setDeleteError(null);
    try {
      const response = await requestAdmin(
        '/users/delete-by-email',
        { method: 'POST', body: { email: normalizedEmail } },
        adminBase,
      );
      if (!adminBase) {
        setAdminBase(response.base);
      }
      clearLocalIntakeCaches(normalizedEmail, null);
      setDeleteState('done');
      setDeleteEmail('');
      await load();
      if (tab === 'users') {
        await loadUsers();
      }
    } catch (err) {
      if (err instanceof HttpError) {
        setDeleteError(`Delete failed (${err.response.status}).`);
      } else {
        setDeleteError((err as Error).message);
      }
      setDeleteState('error');
    }
  }, [adminBase, clearLocalIntakeCaches, deleteEmail, load, loadUsers, tab]);

  const resetByEmail = useCallback(async () => {
    const normalizedEmail = deleteEmail.trim().toLowerCase();
    if (!normalizedEmail) {
      setResetError('Enter an email to reset.');
      setResetState('error');
      return;
    }
    const confirmed = window.confirm(
      `Reset data for ${normalizedEmail}? This clears intake, selfie, and phone verification but keeps the account.`,
    );
    if (!confirmed) {
      return;
    }
    setResetState('working');
    setResetError(null);
    try {
      const response = await requestAdmin(
        '/users/reset-by-email',
        { method: 'POST', body: { email: normalizedEmail } },
        adminBase,
      );
      if (!adminBase) {
        setAdminBase(response.base);
      }
      clearLocalIntakeCaches(normalizedEmail, null);
      setResetState('done');
      await load();
      if (tab === 'users') {
        await loadUsers();
      }
    } catch (err) {
      if (err instanceof HttpError) {
        setResetError(`Reset failed (${err.response.status}).`);
      } else {
        setResetError((err as Error).message);
      }
      setResetState('error');
    }
  }, [adminBase, clearLocalIntakeCaches, deleteEmail, load, loadUsers, tab]);

  const renderVerifications = useMemo(
    () => (
      <Card title="Verifications" description="Review and decision pending verifications.">
        <div className="admin-table">
          <div className="admin-table__head">
            <span>User</span>
            <span>Status</span>
            <span>Reason</span>
            <span>Submitted</span>
            <span>Actions</span>
          </div>
          {verifications.map((v) => (
            <div className="admin-table__row" key={v.id}>
              <span>{v.userId ?? ''}</span>
              <span className={`badge badge-${v.status}`}>{v.status}</span>
              <span>{v.reason ?? ''}</span>
              <span>{new Date(v.submittedAt).toLocaleString()}</span>
              <span className="admin-actions">
                <button onClick={() => void approve(v.id)}>Approve</button>
                <button onClick={() => void deny(v.id)} className="danger">
                  Deny
                </button>
              </span>
            </div>
          ))}
          {!verifications.length && (
            <div className="admin-table__empty">No verifications found.</div>
          )}
        </div>
      </Card>
    ),
    [approve, deny, verifications],
  );

  const renderDisputes = useMemo(
    () => (
      <Card title="Disputes" description="Track and resolve open disputes.">
        <div className="admin-table">
          <div className="admin-table__head">
            <span>ID</span>
            <span>User</span>
            <span>Counterparty</span>
            <span>State</span>
            <span>Actions</span>
          </div>
          {disputes.map((d) => (
            <div className="admin-table__row" key={d.id}>
              <span>{d.id.slice(0, 8)}</span>
              <span>{d.userId ?? ''}</span>
              <span>{d.counterpartyId ?? ''}</span>
              <span className={`badge badge-${d.state}`}>{d.state}</span>
              <span className="admin-actions">
                <button onClick={() => void updateDisputeState(d.id, 'needs_info')}>
                  Needs info
                </button>
                <button
                  onClick={() => void updateDisputeState(d.id, 'resolved')}
                  className="success"
                >
                  Resolve
                </button>
              </span>
            </div>
          ))}
          {!disputes.length && <div className="admin-table__empty">No disputes found.</div>}
        </div>
      </Card>
    ),
    [disputes, updateDisputeState],
  );

  const renderFlags = useMemo(
    () => (
      <Card title="AI Flags" description="AI-flagged items that may need human review.">
        <div className="admin-table admin-table--flags">
          <div className="admin-table__head">
            <span>ID</span>
            <span>Type</span>
            <span>Label</span>
            <span>Risk</span>
            <span>Status</span>
            <span>Actions</span>
          </div>
          {flags.map((f) => (
            <div className="admin-table__row" key={f.id}>
              <span>{f.id.slice(0, 8)}</span>
              <span>{f.objectType ?? ''}</span>
              <span>{f.label ?? ''}</span>
              <span>{f.riskScore ?? ''}</span>
              <span className={`badge badge-${f.status ?? 'open'}`}>{f.status ?? 'open'}</span>
              <span className="admin-actions">
                <button onClick={() => void dismissFlag(f.id)}>Dismiss</button>
                <button onClick={() => void escalateFlag(f.id)} className="danger">
                  Escalate
                </button>
              </span>
            </div>
          ))}
          {!flags.length && <div className="admin-table__empty">No flags found.</div>}
        </div>
      </Card>
    ),
    [dismissFlag, escalateFlag, flags],
  );

  const renderUsers = useMemo(
    () => (
      <Card title="Users" description="Search accounts and reset or delete their data.">
        <form className="admin-user-search" onSubmit={handleUserSearch}>
          <input
            type="text"
            placeholder="Search by email, user ID, or phone"
            value={userQuery}
            onChange={(event) => setUserQuery(event.target.value)}
          />
          <button type="submit" disabled={userState === 'loading'}>
            {userState === 'loading' ? 'Searching...' : 'Search'}
          </button>
          <button type="button" onClick={handleUserClear} disabled={userState === 'loading'}>
            Clear
          </button>
        </form>
        {userError ? <div className="admin-error">Error: {userError}</div> : null}
        <div className="admin-table admin-table--users">
          <div className="admin-table__head admin-table__head--users">
            <span>User</span>
            <span>Status</span>
            <span>Phone</span>
            <span>Selfie</span>
            <span>Trust</span>
            <span>Created</span>
            <span>Actions</span>
          </div>
          {users.map((u) => (
            <div className="admin-table__row admin-table__row--users" key={u.id}>
              <span className="admin-user-meta">
                <strong>{u.email ?? '(no email)'}</strong>
                <span className="muted">{u.id}</span>
                {u.planStatus ? <span className="muted">Plan: {u.planStatus}</span> : null}
                {u.membershipSource ? (
                  <span className="muted">Source: {u.membershipSource}</span>
                ) : null}
                {u.membershipActiveUntil ? (
                  <span className="muted">
                    Premium until: {new Date(u.membershipActiveUntil).toLocaleDateString()}
                  </span>
                ) : null}
              </span>
              <span>{u.verified ? 'Verified' : 'Unverified'}</span>
              <span>
                {u.phoneVerified ? 'Verified' : 'Unverified'}
                {u.phoneNumber ? ` - ${u.phoneNumber}` : u.phone ? ` - ${u.phone}` : ''}
              </span>
              <span className={`badge badge-${u.selfieStatus ?? 'none'}`}>
                {u.selfieStatus ?? 'none'}
              </span>
              <span>
                {typeof u.verificationLevel === 'number' ? `L${u.verificationLevel}` : 'n/a'}
              </span>
              <span>{new Date(u.createdAt).toLocaleString()}</span>
              <span className="admin-actions">
                <span className="admin-plan-controls">
                  <select
                    value={planTierByUser[u.id] ?? deriveUserTier(u)}
                    onChange={(event) =>
                      setPlanTierByUser((prev) => ({
                        ...prev,
                        [u.id]: event.target.value as MembershipTierOption,
                      }))
                    }
                    disabled={Boolean(planBusyByUser[u.id])}
                  >
                    <option value="FREE">Free</option>
                    <option value="MEMBER">Member</option>
                    <option value="FOUNDING">Founding</option>
                  </select>
                  <input
                    type="number"
                    min={0}
                    max={24}
                    value={planMonthsByUser[u.id] ?? '0'}
                    onChange={(event) =>
                      setPlanMonthsByUser((prev) => ({
                        ...prev,
                        [u.id]: event.target.value.replace(/\D/g, '').slice(0, 2) || '0',
                      }))
                    }
                    disabled={Boolean(planBusyByUser[u.id])}
                    title="Complimentary months"
                  />
                  <button
                    className="success"
                    onClick={() => void applyUserPlan(u)}
                    disabled={Boolean(planBusyByUser[u.id])}
                  >
                    {planBusyByUser[u.id] ? 'Saving...' : 'Apply plan'}
                  </button>
                </span>
                <button onClick={() => void resetUser(u.id, u.email)}>Reset</button>
                <button className="danger" onClick={() => void deleteUser(u.id, u.email)}>
                  Delete
                </button>
              </span>
            </div>
          ))}
          {userState === 'loading' && <div className="admin-table__empty">Loading users...</div>}
          {userState !== 'loading' && !users.length && (
            <div className="admin-table__empty">No users found.</div>
          )}
        </div>
      </Card>
    ),
    [
      deleteUser,
      handleUserClear,
      handleUserSearch,
      applyUserPlan,
      planBusyByUser,
      planMonthsByUser,
      planTierByUser,
      resetUser,
      userError,
      userQuery,
      userState,
      users,
    ],
  );

  const renderSelfies = useMemo(
    () => (
      <Card title="Selfies" description="Review pending selfies and override decisions.">
        <div className="admin-selfie-filters">
          <button
            className={selfieScope === 'pending' ? 'active' : ''}
            onClick={() => setSelfieScope('pending')}
          >
            Pending
          </button>
          <button
            className={selfieScope === 'reviewed' ? 'active' : ''}
            onClick={() => setSelfieScope('reviewed')}
          >
            Reviewed
          </button>
        </div>
        <div className="admin-table admin-table--selfies">
          <div className="admin-table__head admin-table__head--selfie">
            <span>User</span>
            <span>Uploaded</span>
            <span>Preview</span>
            <span>Actions</span>
          </div>
          {selfies.map((u) => (
            <div className="admin-table__row admin-table__row--selfie" key={u.id}>
              <span className="admin-selfie-meta">
                <strong>{u.email ?? '(no email)'}</strong>
                <span className="muted">{u.id}</span>
                <span className={`badge badge-${u.selfieStatus}`}>
                  {u.selfieStatus.replace(/_/g, ' ')}
                </span>
                {u.selfieReviewReason ? (
                  <span className="muted">Reason: {u.selfieReviewReason}</span>
                ) : null}
                {u.selfieLastCheckedAt ? (
                  <span className="muted">
                    Last checked: {new Date(u.selfieLastCheckedAt).toLocaleString()}
                  </span>
                ) : null}
              </span>
              <span>
                {u.selfieUploadedAt ? new Date(u.selfieUploadedAt).toLocaleString() : 'N/A'}
              </span>
              <span>
                {selfiePreviews[u.id] ? (
                  <img
                    src={selfiePreviews[u.id]}
                    alt="User selfie"
                    className="admin-selfie-img"
                    loading="lazy"
                    onError={() => {
                      setSelfiePreviews((prev) => {
                        if (!prev[u.id]) {
                          return prev;
                        }
                        const next = { ...prev };
                        delete next[u.id];
                        selfiePreviewRef.current = next;
                        return next;
                      });
                      setSelfiePreviewErrors((prev) => ({
                        ...prev,
                        [u.id]: 'Preview unavailable',
                      }));
                    }}
                  />
                ) : (
                  <div className="admin-selfie-placeholder">
                    {selfiePreviewErrors[u.id] ?? 'Loading preview...'}
                  </div>
                )}
              </span>
              <span className="admin-actions">
                <button className="success" onClick={() => void approveSelfie(u.id)}>
                  Approve
                </button>
                <button className="danger" onClick={() => void rejectSelfie(u.id)}>
                  Reject
                </button>
                <button className="danger" onClick={() => void deleteUser(u.id, u.email)}>
                  Delete user
                </button>
              </span>
            </div>
          ))}
          {!selfies.length && <div className="admin-table__empty">No selfies found.</div>}
        </div>
      </Card>
    ),
    [
      approveSelfie,
      deleteUser,
      rejectSelfie,
      selfiePreviewErrors,
      selfiePreviews,
      selfies,
      selfieScope,
    ],
  );

  const renderPilot = useMemo(() => {
    const latestKpi = pilotStatus?.kpis.latest ?? null;
    const latestMetrics = latestKpi?.metrics ?? null;
    const dailyRows = (pilotStatus?.kpis.daily ?? []).slice(-7).reverse();
    const selectedRegionLabel = pilotStatus?.name ?? selectedPilotRegionKey.toUpperCase();

    const formatMetric = (value: number | null | undefined, suffix = '') => {
      if (value == null || Number.isNaN(value)) {
        return '-';
      }
      return `${value}${suffix}`;
    };

    return (
      <div className="admin-grid admin-pilot">
        <Card
          title="Pilot control"
          description="Manage launch mode, eligibility criteria, and region-level access."
        >
          {pilotError ? <div className="admin-error">Error: {pilotError}</div> : null}
          <div className="admin-pilot__region-actions">
            <label>
              Active region
              <select
                value={selectedPilotRegionKey}
                onChange={(event) => {
                  const nextRegionKey = event.target.value;
                  setSelectedPilotRegionKey(nextRegionKey);
                  void loadPilot(nextRegionKey);
                }}
              >
                {pilotRegions.map((region) => (
                  <option key={region.regionKey} value={region.regionKey}>
                    {region.name} ({region.regionKey.toUpperCase()})
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="admin-primary"
              disabled={pilotState === 'loading'}
              onClick={() => void loadPilot(selectedPilotRegionKey)}
            >
              {pilotState === 'loading' ? 'Loading...' : 'Refresh region'}
            </button>
          </div>

          {pilotStatus ? (
            <div className="admin-pilot__summary">
              <div>
                <p className="admin-pilot__label">Region</p>
                <p className="admin-pilot__value">
                  {pilotStatus.name} ({pilotStatus.regionKey.toUpperCase()})
                </p>
              </div>
              <div>
                <p className="admin-pilot__label">Mode</p>
                <div className="admin-pill">{pilotStatus.mode.replace(/_/g, ' ')}</div>
              </div>
              <div>
                <p className="admin-pilot__label">Invite required</p>
                <div className={`admin-pill ${pilotStatus.inviteRequired ? 'warn' : 'success'}`}>
                  {pilotStatus.inviteRequired ? 'Yes' : 'No'}
                </div>
              </div>
              <div>
                <p className="admin-pilot__label">Eligibility</p>
                <div className={`admin-pill ${pilotStatus.eligibleForPublic ? 'success' : 'warn'}`}>
                  {pilotStatus.eligibleForPublic ? 'Ready to promote' : 'Not yet'}
                </div>
              </div>
            </div>
          ) : (
            <div className="admin-table__empty">Load pilot status to view details.</div>
          )}

          <div className="admin-mode-buttons">
            {(['WAITLIST_ONLY', 'INVITE_ONLY', 'PUBLIC'] as const).map((mode) => (
              <button
                key={mode}
                className={pilotStatus?.mode === mode ? 'active' : ''}
                disabled={pilotState === 'loading' || !pilotStatus}
                onClick={() => {
                  if (!pilotStatus || pilotStatus.mode === mode) {
                    return;
                  }
                  const confirmed = window.confirm(
                    `Switch ${pilotStatus.regionKey.toUpperCase()} mode to ${mode.replace(/_/g, ' ')}?`,
                  );
                  if (confirmed) {
                    void updatePilotMode(mode);
                  }
                }}
              >
                {mode.replace(/_/g, ' ')}
              </button>
            ))}
          </div>

          {pilotStatus ? (
            <div className="admin-pilot__toggle">
              <label>
                <input
                  type="checkbox"
                  checked={pilotStatus.autoPromoteEnabled}
                  disabled={pilotState === 'loading'}
                  onChange={(event) => void toggleAutoPromote(event.target.checked)}
                />
                Enable auto-promote when criteria are met
              </label>
              <p className="admin-pilot__hint">
                Criteria: WAU at least {pilotStatus.criteria.verifiedWauThreshold}, reports/100 at
                most {pilotStatus.criteria.maxReportsPer100Wau},{' '}
                {pilotStatus.criteria.minConsecutiveDays} days.
              </p>
            </div>
          ) : null}
        </Card>

        <Card
          title="Region geography"
          description="Add or update regions with city, state, and ZIP coverage lists."
        >
          <div className="admin-pilot__form">
            <label>
              Region key
              <input
                type="text"
                value={pilotRegionForm.regionKey}
                onChange={(event) =>
                  setPilotRegionForm((prev) => ({
                    ...prev,
                    regionKey: event.target.value.toLowerCase(),
                  }))
                }
                placeholder="e.g. san-antonio"
              />
            </label>
            <label>
              Region name
              <input
                type="text"
                value={pilotRegionForm.name}
                onChange={(event) =>
                  setPilotRegionForm((prev) => ({ ...prev, name: event.target.value }))
                }
                placeholder="San Antonio"
              />
            </label>
            <label>
              Center latitude
              <input
                type="text"
                value={pilotRegionForm.centerLat}
                onChange={(event) =>
                  setPilotRegionForm((prev) => ({ ...prev, centerLat: event.target.value }))
                }
              />
            </label>
            <label>
              Center longitude
              <input
                type="text"
                value={pilotRegionForm.centerLng}
                onChange={(event) =>
                  setPilotRegionForm((prev) => ({ ...prev, centerLng: event.target.value }))
                }
              />
            </label>
            <label>
              Radius miles
              <input
                type="text"
                value={pilotRegionForm.radiusMiles}
                onChange={(event) =>
                  setPilotRegionForm((prev) => ({ ...prev, radiusMiles: event.target.value }))
                }
              />
            </label>
            <label>
              Pilot cities (comma separated)
              <input
                type="text"
                value={pilotRegionForm.pilotCitiesCsv}
                onChange={(event) =>
                  setPilotRegionForm((prev) => ({ ...prev, pilotCitiesCsv: event.target.value }))
                }
                placeholder="Austin, Houston, San Antonio (optional)"
              />
            </label>
            <label>
              ZIP prefixes (comma separated)
              <input
                type="text"
                value={pilotRegionForm.zipPrefixesCsv}
                onChange={(event) =>
                  setPilotRegionForm((prev) => ({ ...prev, zipPrefixesCsv: event.target.value }))
                }
                  placeholder="733, 750, 770, 799, 885 (optional)"
              />
            </label>
            <div className="admin-pilot__region-actions">
              <button
                type="button"
                className="admin-primary"
                disabled={pilotRegionSaveState === 'loading'}
                onClick={() => void savePilotRegion()}
              >
                {pilotRegionSaveState === 'loading' ? 'Saving...' : 'Save region'}
              </button>
              <button
                type="button"
                onClick={() =>
                  setPilotRegionForm({
                    regionKey: '',
                    name: '',
                    centerLat: '',
                    centerLng: '',
                    radiusMiles: '40',
                    pilotCitiesCsv: '',
                    zipPrefixesCsv: '',
                  })
                }
              >
                New region
              </button>
            </div>
            {pilotRegionSaveError ? (
              <div className="admin-error">Error: {pilotRegionSaveError}</div>
            ) : null}
            {pilotStatus ? (
              <p className="muted">
                Current {pilotStatus.regionKey.toUpperCase()} cities:{' '}
                {pilotStatus.pilotCities.length ? pilotStatus.pilotCities.join(', ') : 'none'}
              </p>
            ) : null}
          </div>
        </Card>

        <Card title="KPI snapshot" description={`Daily rollups for ${selectedRegionLabel}.`}>
          {latestKpi ? (
            <div className="admin-kpi-grid">
              <div className="admin-kpi-card">
                <p>Total signups</p>
                <strong>{formatMetric(latestMetrics?.totalSignupsInPilot)}</strong>
              </div>
              <div className="admin-kpi-card">
                <p>Verified WAU</p>
                <strong>{formatMetric(latestMetrics?.verifiedWAUInPilot)}</strong>
              </div>
              <div className="admin-kpi-card">
                <p>Reports / 100 WAU</p>
                <strong>{formatMetric(latestMetrics?.reportsPer100WAU)}</strong>
              </div>
              <div className="admin-kpi-card">
                <p>Median viable profiles</p>
                <strong>{formatMetric(latestMetrics?.medianViableProfilesCount)}</strong>
              </div>
            </div>
          ) : (
            <div className="admin-table__empty">No KPI data yet.</div>
          )}

          {dailyRows.length ? (
            <div className="admin-table admin-table--kpi">
              <div className="admin-table__head admin-table__head--kpi">
                <span>Date</span>
                <span>Signups</span>
                <span>Verified WAU</span>
                <span>Reports/100</span>
                <span>Median viable</span>
              </div>
              {dailyRows.map((row) => (
                <div className="admin-table__row admin-table__row--kpi" key={row.date}>
                  <span>{new Date(row.date).toLocaleDateString()}</span>
                  <span>{formatMetric(row.metrics.totalSignupsInPilot)}</span>
                  <span>{formatMetric(row.metrics.verifiedWAUInPilot)}</span>
                  <span>{formatMetric(row.metrics.reportsPer100WAU)}</span>
                  <span>{formatMetric(row.metrics.medianViableProfilesCount)}</span>
                </div>
              ))}
            </div>
          ) : null}
        </Card>

        <Card
          title="Generate invites"
          description={`Create invite campaigns for ${selectedRegionLabel}.`}
        >
          <div className="admin-pilot__form">
            <label>
              Campaign name
              <input
                type="text"
                value={pilotCampaignName}
                onChange={(event) => setPilotCampaignName(event.target.value)}
              />
            </label>
            <label>
              Source
              <select
                value={pilotCampaignSource}
                onChange={(event) =>
                  setPilotCampaignSource(event.target.value as 'qr' | 'partner' | 'manual')
                }
              >
                <option value="qr">QR</option>
                <option value="partner">Partner</option>
                <option value="manual">Manual</option>
              </select>
            </label>
            <label>
              Campaign max uses
              <input
                type="number"
                min={1}
                value={pilotCampaignMaxUses}
                onChange={(event) => setPilotCampaignMaxUses(event.target.value)}
              />
            </label>
            <label>
              Uses per invite
              <input
                type="number"
                min={1}
                value={pilotCampaignInviteUses}
                onChange={(event) => setPilotCampaignInviteUses(event.target.value)}
              />
            </label>
            <label>
              Expires at (optional)
              <input
                type="datetime-local"
                value={pilotCampaignExpires}
                onChange={(event) => setPilotCampaignExpires(event.target.value)}
              />
            </label>
            <button
              type="button"
              className="admin-primary"
              disabled={pilotInviteBusy}
              onClick={() => void createPilotCampaign()}
            >
              {pilotInviteBusy ? 'Generating...' : 'Generate invite campaign'}
            </button>
            {pilotInviteError ? <div className="admin-error">Error: {pilotInviteError}</div> : null}
            {pilotInviteResult ? (
              <div className="admin-pilot__result">
                <p>
                  Invite URL:{' '}
                  <a href={pilotInviteResult.inviteUrl}>{pilotInviteResult.inviteUrl}</a>
                </p>
                {pilotInviteResult.qrPayload ? (
                  <p className="muted">QR payload: {pilotInviteResult.qrPayload}</p>
                ) : null}
              </div>
            ) : null}
          </div>
        </Card>
      </div>
    );
  }, [
    createPilotCampaign,
    loadPilot,
    pilotCampaignExpires,
    pilotCampaignInviteUses,
    pilotCampaignMaxUses,
    pilotCampaignName,
    pilotCampaignSource,
    pilotError,
    pilotInviteBusy,
    pilotInviteError,
    pilotInviteResult,
    pilotRegionForm.centerLat,
    pilotRegionForm.centerLng,
    pilotRegionForm.name,
    pilotRegionForm.pilotCitiesCsv,
    pilotRegionForm.radiusMiles,
    pilotRegionForm.regionKey,
    pilotRegionForm.zipPrefixesCsv,
    pilotRegionSaveError,
    pilotRegionSaveState,
    pilotRegions,
    pilotState,
    pilotStatus,
    savePilotRegion,
    selectedPilotRegionKey,
    toggleAutoPromote,
    updatePilotMode,
  ]);

  const renderReferrals = useMemo(() => {
    const metrics = referralMetrics;
    return (
      <div className="admin-grid admin-referrals">
        <Card
          title="Referral metrics"
          description="Track founding + referral credits for the pilot."
        >
          {referralError ? <div className="admin-error">Error: {referralError}</div> : null}
          {metrics ? (
            <>
              <div className="admin-pilot__summary">
                <div>
                  <p className="admin-pilot__label">Region</p>
                  <p className="admin-pilot__value">{metrics.regionKey.toUpperCase()}</p>
                </div>
                <div>
                  <p className="admin-pilot__label">Accepted users</p>
                  <p className="admin-pilot__value">{metrics.acceptedUsers}</p>
                </div>
                <div>
                  <p className="admin-pilot__label">Total credit months</p>
                  <p className="admin-pilot__value">{metrics.credits.totalMonths}</p>
                </div>
              </div>
              <div className="admin-kpi-grid">
                <div className="admin-kpi-card">
                  <p>Pending referrals</p>
                  <strong>{metrics.counts.pending}</strong>
                </div>
                <div className="admin-kpi-card">
                  <p>Accepted referrals</p>
                  <strong>{metrics.counts.accepted}</strong>
                </div>
                <div className="admin-kpi-card">
                  <p>Qualified referrals</p>
                  <strong>{metrics.counts.qualified}</strong>
                </div>
                <div className="admin-kpi-card">
                  <p>Revoked referrals</p>
                  <strong>{metrics.counts.revoked}</strong>
                </div>
              </div>
            </>
          ) : (
            <div className="admin-table__empty">Load referral metrics to view totals.</div>
          )}
        </Card>

        <Card title="Referral configuration" description="Tune founding and referral credits.">
          <div className="admin-pilot__form">
            <label>
              Founding months
              <input
                type="number"
                min={0}
                value={referralConfigForm.foundingMonths}
                onChange={(event) =>
                  setReferralConfigForm((prev) => ({ ...prev, foundingMonths: event.target.value }))
                }
              />
            </label>
            <label>
              Referral months
              <input
                type="number"
                min={0}
                value={referralConfigForm.referralMonths}
                onChange={(event) =>
                  setReferralConfigForm((prev) => ({ ...prev, referralMonths: event.target.value }))
                }
              />
            </label>
            <label>
              Annual referral cap (months)
              <input
                type="number"
                min={0}
                value={referralConfigForm.annualReferralCap}
                onChange={(event) =>
                  setReferralConfigForm((prev) => ({
                    ...prev,
                    annualReferralCap: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              Min active days
              <input
                type="number"
                min={0}
                value={referralConfigForm.minActiveDays}
                onChange={(event) =>
                  setReferralConfigForm((prev) => ({ ...prev, minActiveDays: event.target.value }))
                }
              />
            </label>
            <label>
              Min messages
              <input
                type="number"
                min={0}
                value={referralConfigForm.minMessages}
                onChange={(event) =>
                  setReferralConfigForm((prev) => ({ ...prev, minMessages: event.target.value }))
                }
              />
            </label>
            <button
              type="button"
              className="admin-primary"
              disabled={referralState === 'loading'}
              onClick={() => void saveReferralConfig()}
            >
              {referralState === 'loading' ? 'Saving...' : 'Save config'}
            </button>
          </div>
        </Card>
      </div>
    );
  }, [referralConfigForm, referralError, referralMetrics, referralState, saveReferralConfig]);

  const renderDangerZone = useMemo(
    () => (
      <Card title="Danger Zone" description="Reset or delete a user account to start over.">
        <div className="admin-danger">
          <label className="admin-danger__label">Email</label>
          <div className="admin-danger__row">
            <input
              type="email"
              value={deleteEmail}
              placeholder="name@example.com"
              onChange={(event) => setDeleteEmail(event.target.value)}
            />
          </div>
          <div className="admin-danger__actions">
            <button onClick={() => void resetByEmail()} disabled={resetState === 'working'}>
              {resetState === 'working' ? 'Resetting...' : 'Reset data'}
            </button>
            <button
              className="danger"
              onClick={() => void deleteByEmail()}
              disabled={deleteState === 'working'}
            >
              {deleteState === 'working' ? 'Deleting...' : 'Delete user'}
            </button>
          </div>
          <p className="admin-danger__hint">
            Reset keeps the account but clears intake, phone, and selfie data. Delete removes the
            account entirely.
          </p>
          {resetError ? <div className="admin-danger__error">{resetError}</div> : null}
          {deleteError ? <div className="admin-danger__error">{deleteError}</div> : null}
          {resetState === 'done' ? (
            <div className="admin-danger__success">User data reset.</div>
          ) : null}
          {deleteState === 'done' ? (
            <div className="admin-danger__success">User deleted.</div>
          ) : null}
        </div>
      </Card>
    ),
    [deleteByEmail, deleteEmail, deleteError, deleteState, resetByEmail, resetError, resetState],
  );

  const styles = `
    .admin-shell { padding: 2rem; display: grid; gap: 1.5rem; }
    .admin-shell__header { display: grid; gap: 0.6rem; }
    .admin-shell__subtitle { color: #4b5563; margin: 0; }
    .admin-tabs { display: flex; gap: 0.5rem; flex-wrap: wrap; align-items: center; }
    .admin-tabs button { border: 1px solid #e5e7eb; background: #fff; padding: 0.45rem 0.85rem; border-radius: 999px; cursor: pointer; }
    .admin-tabs button.active { background: #111827; color: #fff; border-color: #111827; }
    .admin-tabs button:disabled { opacity: 0.6; cursor: not-allowed; }
    .admin-selfie-filters { display: flex; gap: 0.5rem; margin-bottom: 0.75rem; }
    .admin-selfie-filters button { border: 1px solid #e5e7eb; background: #fff; padding: 0.35rem 0.75rem; border-radius: 999px; cursor: pointer; font-size: 0.85rem; }
    .admin-selfie-filters button.active { background: #111827; color: #fff; border-color: #111827; }
    .admin-error { padding: 0.75rem 1rem; border-radius: 12px; border: 1px solid #fca5a5; background: #fef2f2; color: #b91c1c; }
    .admin-grid { display: grid; gap: 1.25rem; }
    .admin-card { border: 1px solid #e5e7eb; border-radius: 12px; padding: 1rem; background: #fff; }
    .admin-card__header h3 { margin: 0 0 0.25rem 0; }
    .admin-card__desc { margin: 0; color: #6b7280; }
    .admin-danger { display: grid; gap: 0.75rem; }
    .admin-danger__row { display: flex; gap: 0.5rem; flex-wrap: wrap; }
    .admin-danger__actions { display: flex; gap: 0.5rem; flex-wrap: wrap; }
    .admin-danger__row input { flex: 1; min-width: 220px; border: 1px solid #e5e7eb; border-radius: 8px; padding: 0.4rem 0.6rem; }
    .admin-danger__label { font-weight: 600; color: #111827; }
    .admin-danger__hint { color: #6b7280; margin: 0; font-size: 0.9rem; }
    .admin-danger__error { padding: 0.5rem 0.75rem; border-radius: 10px; border: 1px solid #fecdd3; background: #fff1f2; color: #b91c1c; }
    .admin-danger__success { padding: 0.5rem 0.75rem; border-radius: 10px; border: 1px solid #bbf7d0; background: #f0fdf4; color: #15803d; }
    .admin-table { width: 100%; display: grid; gap: 0.35rem; }
    .admin-table__head, .admin-table__row { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 0.5rem; align-items: center; }
    .admin-table__head { font-weight: 600; color: #4b5563; border-bottom: 1px solid #e5e7eb; padding-bottom: 0.35rem; }
    .admin-table__row { padding: 0.3rem 0; border-bottom: 1px solid #f3f4f6; }
    .admin-table--selfies .admin-table__head, .admin-table--selfies .admin-table__row { grid-template-columns: 2fr 1fr 2fr 1fr; }
    .admin-table--flags .admin-table__head, .admin-table--flags .admin-table__row { grid-template-columns: 0.9fr 0.9fr 1.4fr 0.7fr 0.9fr 1.4fr; }
    .admin-table--users .admin-table__head, .admin-table--users .admin-table__row { grid-template-columns: 2fr 1fr 1fr 1fr 1fr 1fr 1fr; }
    .admin-table--kpi .admin-table__head, .admin-table--kpi .admin-table__row { grid-template-columns: repeat(5, minmax(0, 1fr)); }
    .admin-selfie-img { max-width: 140px; max-height: 140px; border-radius: 8px; object-fit: cover; box-shadow: 0 1px 4px rgba(0,0,0,0.1); }
    .admin-selfie-placeholder { width: 140px; height: 140px; border-radius: 8px; border: 1px dashed #cbd5f5; color: #6b7280; display: grid; place-items: center; font-size: 0.8rem; text-align: center; padding: 0.5rem; }
    .admin-selfie-meta { display: grid; gap: 0.15rem; }
    .admin-user-meta { display: grid; gap: 0.15rem; }
    .admin-user-search { display: flex; gap: 0.5rem; flex-wrap: wrap; margin-bottom: 0.75rem; }
    .admin-user-search input { flex: 1; min-width: 220px; border: 1px solid #e5e7eb; border-radius: 8px; padding: 0.4rem 0.6rem; }
    .admin-user-search button { border: 1px solid #e5e7eb; background: #f9fafb; padding: 0.35rem 0.75rem; border-radius: 8px; cursor: pointer; }
    .muted { color: #6b7280; font-size: 0.85rem; }
    .admin-actions { display: flex; gap: 0.35rem; flex-wrap: wrap; }
    .admin-actions button { border: 1px solid #e5e7eb; background: #f9fafb; padding: 0.25rem 0.6rem; border-radius: 8px; cursor: pointer; }
    .admin-plan-controls { display: inline-flex; gap: 0.35rem; align-items: center; flex-wrap: wrap; }
    .admin-plan-controls select, .admin-plan-controls input { border: 1px solid #d1d5db; border-radius: 8px; padding: 0.2rem 0.45rem; background: #fff; font-size: 0.8rem; }
    .admin-plan-controls input { width: 4.25rem; }
    .admin-actions button.danger { border-color: #fecdd3; background: #fff1f2; color: #b91c1c; }
    .admin-actions button.success { border-color: #bbf7d0; background: #f0fdf4; color: #15803d; }
    .admin-table__empty { color: #6b7280; padding: 0.5rem 0; }
    .badge { padding: 0.15rem 0.45rem; border-radius: 999px; font-size: 0.8rem; text-transform: capitalize; background: #f3f4f6; color: #111827; display: inline-block; width: fit-content; }
    .badge-approved, .badge-resolved { background: #ecfdf3; color: #166534; }
    .badge-denied, .badge-dismissed { background: #fef2f2; color: #b91c1c; }
    .badge-needs_info, .badge-escalated { background: #eef2ff; color: #3730a3; }
    .badge-needs_manual_review { background: #fffbeb; color: #92400e; }
    .admin-pilot { gap: 1.5rem; }
    .admin-pilot__summary { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 1rem; margin-bottom: 1rem; }
    .admin-pilot__label { margin: 0; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.08em; color: #6b7280; }
    .admin-pilot__value { margin: 0.15rem 0 0; font-weight: 600; color: #111827; }
    .admin-pill { display: inline-flex; align-items: center; gap: 0.35rem; border-radius: 999px; padding: 0.25rem 0.75rem; background: #eef2ff; color: #3730a3; font-size: 0.8rem; font-weight: 600; width: fit-content; }
    .admin-pill.success { background: #ecfdf3; color: #166534; }
    .admin-pill.warn { background: #fffbeb; color: #92400e; }
    .admin-mode-buttons { display: flex; gap: 0.5rem; flex-wrap: wrap; margin-top: 0.5rem; }
    .admin-mode-buttons button { border: 1px solid #e5e7eb; background: #fff; padding: 0.4rem 0.85rem; border-radius: 999px; cursor: pointer; font-size: 0.85rem; }
    .admin-mode-buttons button.active { background: #111827; color: #fff; border-color: #111827; }
    .admin-pilot__region-actions { display: flex; flex-wrap: wrap; gap: 0.6rem; align-items: end; margin-bottom: 1rem; }
    .admin-pilot__region-actions label { display: grid; gap: 0.25rem; font-size: 0.85rem; color: #374151; min-width: 260px; flex: 1; }
    .admin-pilot__region-actions select { border: 1px solid #e5e7eb; border-radius: 8px; padding: 0.35rem 0.6rem; background: #fff; }
    .admin-pilot__region-actions button { border: 1px solid #d1d5db; background: #fff; color: #111827; border-radius: 8px; padding: 0.45rem 0.8rem; cursor: pointer; }
    .admin-pilot__toggle { margin-top: 1rem; display: grid; gap: 0.5rem; }
    .admin-pilot__toggle input { margin-right: 0.5rem; }
    .admin-pilot__hint { color: #6b7280; font-size: 0.85rem; margin: 0; }
    .admin-kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 1rem; margin-bottom: 1rem; }
    .admin-kpi-card { border: 1px solid #e5e7eb; border-radius: 12px; padding: 0.75rem; background: #f9fafb; display: grid; gap: 0.35rem; }
    .admin-kpi-card p { margin: 0; font-size: 0.8rem; color: #6b7280; }
    .admin-kpi-card strong { font-size: 1.1rem; color: #111827; }
    .admin-pilot__form { display: grid; gap: 0.75rem; }
    .admin-pilot__form label { display: grid; gap: 0.25rem; font-size: 0.85rem; color: #374151; }
    .admin-pilot__form input, .admin-pilot__form select { border: 1px solid #e5e7eb; border-radius: 8px; padding: 0.35rem 0.6rem; }
    .admin-primary { border: none; background: #111827; color: #fff; padding: 0.5rem 0.9rem; border-radius: 8px; font-weight: 600; cursor: pointer; }
    .admin-pilot__result { border-radius: 10px; background: #f3f4f6; padding: 0.75rem; font-size: 0.85rem; color: #111827; }
  `;

  return (
    <div className="admin-shell">
      <style>{styles}</style>
      <header className="admin-shell__header">
        <h1>Admin Console</h1>
        <p className="admin-shell__subtitle">
          Lightweight controls for verifications, disputes, AI flags, and selfies.
        </p>
        <div className="admin-tabs">
          <button
            className={tab === 'verifications' ? 'active' : ''}
            onClick={() => setTab('verifications')}
          >
            Verifications
          </button>
          <button className={tab === 'disputes' ? 'active' : ''} onClick={() => setTab('disputes')}>
            Disputes
          </button>
          <button className={tab === 'flags' ? 'active' : ''} onClick={() => setTab('flags')}>
            AI Flags
          </button>
          <button className={tab === 'users' ? 'active' : ''} onClick={() => setTab('users')}>
            Users
          </button>
          <button
            className={tab === 'moderation' ? 'active' : ''}
            onClick={() => setTab('moderation')}
          >
            Moderation
          </button>
          <button className={tab === 'trust' ? 'active' : ''} onClick={() => setTab('trust')}>
            Trust
          </button>
          <button className={tab === 'selfies' ? 'active' : ''} onClick={() => setTab('selfies')}>
            Selfies
          </button>
          <button
            className={tab === 'referrals' ? 'active' : ''}
            onClick={() => setTab('referrals')}
          >
            Referrals
          </button>
          <button className={tab === 'pilot' ? 'active' : ''} onClick={() => setTab('pilot')}>
            Pilot
          </button>
          <button onClick={() => void load()} disabled={state === 'loading'}>
            Refresh
          </button>
        </div>
        {error ? <div className="admin-error">Error: {error}</div> : null}
      </header>

      <main className="admin-grid">
        {tab === 'verifications' && renderVerifications}
        {tab === 'disputes' && renderDisputes}
        {tab === 'flags' && renderFlags}
        {tab === 'users' && renderUsers}
        {tab === 'moderation' && <ModerationQueuePanel />}
        {tab === 'trust' && <TrustStatusPanel />}
        {tab === 'selfies' && renderSelfies}
        {tab === 'selfies' && renderDangerZone}
        {tab === 'referrals' && renderReferrals}
        {tab === 'pilot' && <PilotControlsPanel />}
        {tab === 'pilot' && renderPilot}
      </main>
    </div>
  );
};
