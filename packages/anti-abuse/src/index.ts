/* eslint-disable @typescript-eslint/no-explicit-any */

export type AbuseEvidence = {
  account: { id: string; createdAt: number; emailDomain?: string; phoneRegion?: string };
  profile: { hasFace?: boolean; faceMatchOK?: boolean; livenessOK?: boolean; images?: number };
  network: { ipCountry?: string; lastCountries?: string[]; deviceId?: string; devicesSeen?: number };
  behavior: { likeRate?: number; msgRate?: number; linkRate?: number; replyRate?: number; velocity?: number };
  text: { firstMsg?: string; lastMsg?: string; containsCryptoTerms?: boolean; moneyAsk?: boolean; externalLink?: boolean };
  graph?: { outDegree?: number; inDegree?: number; triads?: number };
};

export type Risk = { score: number; reasons: string[]; actions: Array<"warn" | "hold" | "kyc" | "shadowban" | "watchlist"> };

const kwMoney = [/wire/i, /crypto/i, /bitcoin/i, /gift *card/i, /urgent/i, /western union/i, /pay ?fees/i];

function any(rx: RegExp[], s?: string) {
  return !!(s && rx.some((r) => r.test(s)));
}

export function scoreRisk(ev: AbuseEvidence): Risk {
  const reasons: string[] = [];
  let score = 0;

  if (ev.profile && ev.profile.hasFace === false) {
    score += 0.25;
    reasons.push("no_face");
  }
  if (ev.profile && ev.profile.faceMatchOK === false) {
    score += 0.35;
    reasons.push("face_mismatch");
  }
  if (ev.profile && ev.profile.livenessOK === false) {
    score += 0.35;
    reasons.push("liveness_fail");
  }

  if ((ev.behavior?.linkRate ?? 0) > 0.5) {
    score += 0.2;
    reasons.push("links_spammy");
  }
  if ((ev.behavior?.msgRate ?? 0) > 60) {
    score += 0.15;
    reasons.push("high_msg_velocity");
  }
  if ((ev.behavior?.likeRate ?? 0) > 0.95 && (ev.behavior?.replyRate ?? 1) < 0.05) {
    score += 0.15;
    reasons.push("spray_and_pray");
  }

  const moneyLike =
    ev.text?.moneyAsk === true ||
    any(kwMoney, ev.text?.firstMsg) ||
    any(kwMoney, ev.text?.lastMsg) ||
    ev.text?.containsCryptoTerms === true;
  if (moneyLike) {
    score += 0.4;
    reasons.push("money_request_terms");
  }
  if (ev.text?.externalLink) {
    score += 0.2;
    reasons.push("external_link");
  }

  if ((ev.graph?.outDegree ?? 0) > 200 && (ev.graph?.inDegree ?? 0) < 5) {
    score += 0.2;
    reasons.push("one_way_broadcast");
  }

  const hops = new Set(ev.network?.lastCountries ?? []);
  if (hops.size >= 3) {
    score += 0.1;
    reasons.push("many_geo_hops");
  }

  score = Math.max(0, Math.min(1, score));

  const actions: Risk["actions"] = [];
  const kycThresh = Number(process.env.RISK_KYC_THRESHOLD ?? 0.8);
  const sbThresh = Number(process.env.RISK_SHADOWBAN_THRESHOLD ?? 0.92);
  const watchThresh = Number(process.env.RISK_WATCHLIST_THRESHOLD ?? 0.65);

  if (score >= sbThresh) {
    actions.push("shadowban", "kyc");
  } else if (score >= kycThresh) {
    actions.push("kyc");
  } else if (score >= watchThresh) {
    actions.push("watchlist", "warn");
  }

  return { score, reasons, actions };
}
