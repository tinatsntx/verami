export type RcfaFormName = "QUICK" | "FULL";

export type RcfaItemFormat =
  | "likert5"
  | "likert5_attention_check"
  | "forced_choice_pair"
  | "scenario_sjt"
  | "allocation_10"
  | "microtask_allocation_10"
  | "preference"
  | "preference_single_select";

export type RcfaParticipantItem = {
  id: string;
  format: RcfaItemFormat;
  stem: string;
  required?: boolean;
  allow_not_applicable?: boolean;
  options?: string[] | { ref?: string } | Record<string, unknown>;
  option_a?: string;
  option_b?: string;
  A_label?: string;
  B_label?: string;
};

export type RcfaParticipantModule = {
  name: string;
  purpose?: string;
  items: RcfaParticipantItem[];
};

export type RcfaParticipantView = {
  instructions?: {
    intro?: string;
    how_to_answer?: string[];
    privacy_note?: string;
  };
  option_sets?: Record<string, unknown>;
  modules: RcfaParticipantModule[];
};

export type RcfaScoringKey = {
  constructs: Array<{
    id: string;
    name: string;
    definition?: string;
    interpret_high?: string;
    interpret_low?: string;
  }>;
  item_map: Record<string, any>;
  validity_scales?: Record<string, any>;
  data_quality_score?: {
    penalties?: Array<{ name: string; rule: string }>;
    interpretation_bands?: Array<{ band: string; label: string; guidance?: string }>;
  };
  forms: {
    quick: { items: string[] };
    full: { items: string[] };
    preferences_optional?: { items: string[] };
  };
  matching_model?: Record<string, any>;
};

export type RcfaResponsePayload =
  | { value: number }
  | { value: string }
  | { choice: "A" | "B" | "C" | "D" }
  | { aPoints: number }
  | { notApplicable: true }
  | Record<string, unknown>;

export type RcfaValidityFlag = {
  id: string;
  level: "moderate" | "high";
  message: string;
};

export type RcfaValidityReport = {
  attentionFailed: string[];
  impressionManagement: "none" | "moderate" | "high";
  inconsistencyPairs: Array<{ a: string; b: string; diff: number }>;
  responsePatternFlags: string[];
  speedingFlag: boolean;
  dataQualityScore: number;
  interpretability: "INTERPRETABLE" | "CAUTION" | "NOT_INTERPRETABLE";
  flags: RcfaValidityFlag[];
};

export type RcfaProfileSummary = {
  constructs: Array<{
    id: string;
    name: string;
    score: number;
    normStatus: string;
    uncertainty: number;
    summary: string;
  }>;
  interpretability: RcfaValidityReport["interpretability"];
  dataQualityScore: number;
};

export type RcfaCompatibilityDimension = {
  id: string;
  label: string;
  type: "FOUNDATIONAL" | "PROCESS";
  status: "STRONG" | "GOOD" | "MIXED" | "WATCH" | "UNKNOWN";
  explanation: string;
};

export type RcfaCompatibilityResult = {
  vector: RcfaCompatibilityDimension[];
  foundationalFit: {
    mismatches: string[];
    notes: string[];
  };
  rankValue: number | null;
  eligibleForRanking: boolean;
};
