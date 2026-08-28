type UnknownRecord = Record<string, unknown>;

function asRecord(value: unknown): UnknownRecord | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

export function sanitizeMemberSlate(value: unknown): UnknownRecord[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((entry) => {
    const source = asRecord(entry);
    if (!source || typeof source.id !== "string") {
      return [];
    }
    const card: UnknownRecord = { id: source.id };
    for (const key of ["displayName", "summary", "photoUrl"] as const) {
      if (typeof source[key] === "string" && source[key].trim().length) {
        card[key] = source[key];
      }
    }
    if (typeof source.age === "number" && Number.isFinite(source.age)) {
      card.age = source.age;
    }

    const extras = asRecord(source.extras);
    const distanceKm = typeof source.distanceKm === "number" ? source.distanceKm : extras?.distanceKm;
    const distanceMiles = typeof source.distanceMiles === "number" ? source.distanceMiles : extras?.distanceMiles;
    if (typeof distanceKm === "number" && Number.isFinite(distanceKm)) {
      card.distanceKm = distanceKm;
    }
    if (typeof distanceMiles === "number" && Number.isFinite(distanceMiles)) {
      card.distanceMiles = distanceMiles;
    }
    const reasons = Array.isArray(source.whyYoureSeeingThis)
      ? source.whyYoureSeeingThis
      : Array.isArray(extras?.reasons)
        ? extras.reasons
        : [];
    const safeReasons = reasons
      .filter((reason): reason is string => typeof reason === "string")
      .map((reason) => reason.trim())
      .filter(Boolean)
      .slice(0, 3);
    if (safeReasons.length) {
      card.whyYoureSeeingThis = safeReasons;
    }
    return [card];
  });
}

export function sanitizeMemberProfilerMeta(value: unknown): UnknownRecord {
  const source = asRecord(value);
  if (!source) {
    return {};
  }
  const safe: UnknownRecord = {};
  for (const key of ["confidence", "flowClosed", "stopReason", "nextAction", "sensitiveConsent"] as const) {
    const entry = source[key];
    if (typeof entry === "number" || typeof entry === "boolean" || typeof entry === "string" || entry === null) {
      safe[key] = entry;
    }
  }
  const askedQuestions = source.askedQuestions;
  if (typeof askedQuestions === "number" && Number.isFinite(askedQuestions)) {
    safe.askedQuestions = askedQuestions;
  } else if (Array.isArray(askedQuestions)) {
    safe.askedQuestions = askedQuestions.length;
  }
  for (const key of ["stateTokenIssuedAt", "stateTokenExpiresAt"] as const) {
    if (typeof source[key] === "number" && Number.isFinite(source[key])) {
      safe[key] = source[key];
    }
  }
  if (typeof source.traitSummary === "string" && source.traitSummary.trim().length) {
    safe.traitSummary = source.traitSummary;
  }
  return safe;
}
