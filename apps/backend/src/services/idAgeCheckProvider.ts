import { randomUUID } from "crypto";

import sharp from "sharp";

export type IdAgeCheckInput = {
  idFrontImage: Buffer;
  idBackImage?: Buffer | null;
  selfieImage: Buffer;
  promptResponses?: string[];
};

export type IdAgeCheckResult = {
  ageVerified: boolean;
  faceMatch: boolean;
  reasonCodes: string[];
  providerCheckId: string;
  provider: string;
};

export interface IdAgeCheckProvider {
  verify(input: IdAgeCheckInput): Promise<IdAgeCheckResult>;
}

export type StubIdAgeCheckOutcome = "pass" | "age_fail" | "face_fail" | "both_fail";

const PROVIDER_NAME = "stub_id_age_check_v1";
const forcedOutcomes = new Set<StubIdAgeCheckOutcome>(["pass", "age_fail", "face_fail", "both_fail"]);

function parseForcedOutcome(raw: string | undefined): StubIdAgeCheckOutcome | null {
  if (typeof raw !== "string") {
    return null;
  }
  const normalized = raw.trim().toLowerCase() as StubIdAgeCheckOutcome;
  if (!forcedOutcomes.has(normalized)) {
    return null;
  }
  return normalized;
}

async function hasSufficientImageQuality(image: Buffer): Promise<boolean> {
  try {
    const metadata = await sharp(image, { failOnError: false }).metadata();
    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;
    return Math.min(width, height) >= 480;
  } catch {
    return false;
  }
}

class StubIdAgeCheckProvider implements IdAgeCheckProvider {
  async verify(input: IdAgeCheckInput): Promise<IdAgeCheckResult> {
    const providerCheckId = `idchk_${randomUUID()}`;
    const forcedOutcome = parseForcedOutcome(process.env.ID_AGE_CHECK_STUB_FORCE_OUTCOME);
    if (forcedOutcome) {
      return this.forcedResult(forcedOutcome, providerCheckId);
    }

    const frontOk = await hasSufficientImageQuality(input.idFrontImage);
    const selfieOk = await hasSufficientImageQuality(input.selfieImage);
    if (!frontOk || !selfieOk) {
      return {
        ageVerified: false,
        faceMatch: false,
        reasonCodes: ["image_quality_low"],
        providerCheckId,
        provider: PROVIDER_NAME,
      };
    }

    return {
      ageVerified: true,
      faceMatch: true,
      reasonCodes: ["stub_not_vendor_backed"],
      providerCheckId,
      provider: PROVIDER_NAME,
    };
  }

  private forcedResult(outcome: StubIdAgeCheckOutcome, providerCheckId: string): IdAgeCheckResult {
    switch (outcome) {
      case "age_fail":
        return {
          ageVerified: false,
          faceMatch: true,
          reasonCodes: ["forced_age_fail"],
          providerCheckId,
          provider: PROVIDER_NAME,
        };
      case "face_fail":
        return {
          ageVerified: true,
          faceMatch: false,
          reasonCodes: ["forced_face_fail"],
          providerCheckId,
          provider: PROVIDER_NAME,
        };
      case "both_fail":
        return {
          ageVerified: false,
          faceMatch: false,
          reasonCodes: ["forced_both_fail"],
          providerCheckId,
          provider: PROVIDER_NAME,
        };
      case "pass":
      default:
        return {
          ageVerified: true,
          faceMatch: true,
          reasonCodes: ["forced_pass"],
          providerCheckId,
          provider: PROVIDER_NAME,
        };
    }
  }
}

// TODO: replace this stub with a production vendor integration that performs
// document age verification + selfie/ID face comparison with provider SLAs.
export function getIdAgeCheckProvider(): IdAgeCheckProvider {
  return new StubIdAgeCheckProvider();
}
