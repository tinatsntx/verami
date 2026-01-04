export type IntakeQuestionType =
  | "single_choice"
  | "multi_choice"
  | "scale"
  | "free_text"
  | "number"
  | "boolean";

export interface IntakeOption {
  id: string;
  label: string;
  value: string | number | boolean;
}

export interface IntakeQuestion {
  id: IntakeQuestionId;
  type: IntakeQuestionType;
  title: string;
  description?: string;
  options?: IntakeOption[];
  required: boolean;
  groupKey?: string;
  order: number;
}

export type IntakeQuestionId =
  | "account.email"
  | "account.phone"
  | "account.otpConsent"
  | "basics.displayName"
  | "basics.birthdate"
  | "basics.pronouns"
  | "basics.relationshipIntent"
  | "basics.genderIdentities"
  | "basics.sexualOrientations"
  | "basics.relationshipStyles"
  | "location.city"
  | "location.postalCode"
  | "location.coordinates"
  | "location.willingToTravelKm"
  | "location.availability.timezone"
  | "location.availability.typicalWeek"
  | "location.availability.budget"
  | "preferences.ageMin"
  | "preferences.ageMax"
  | "preferences.values"
  | "preferences.interests"
  | "dealbreakers.mustNot"
  | "dealbreakers.lifestyle.smoking"
  | "dealbreakers.lifestyle.drinking"
  | "dealbreakers.lifestyle.wantsKids"
  | "dealbreakers.safety"
  | "media.photos"
  | "review.matchmakingConsent"
  | "review.verificationConsent"
  | "review.videoCheckOk"
  | "review.notesForMatchmaker";

// Intake questions aligned 1:1 with IntakeDraft fields.
export const intakeQuestions: IntakeQuestion[] = [
  {
    id: "account.email",
    type: "free_text",
    title: "What email should we use?",
    description: "We’ll verify this for account access and updates.",
    required: true,
    groupKey: "account",
    order: 10
  },
  {
    id: "account.phone",
    type: "free_text",
    title: "What’s your phone number?",
    description: "Optional; helps with OTP and concierge SMS.",
    required: false,
    groupKey: "account",
    order: 11
  },
  {
    id: "account.otpConsent",
    type: "boolean",
    title: "Can we send you OTP codes?",
    description: "Required to verify your contact info.",
    required: true,
    groupKey: "account",
    order: 12
  },
  {
    id: "basics.displayName",
    type: "free_text",
    title: "What name should we use?",
    required: true,
    groupKey: "basics",
    order: 20
  },
  {
    id: "basics.birthdate",
    type: "free_text",
    title: "What’s your birthdate? (YYYY-MM-DD)",
    required: false,
    groupKey: "basics",
    order: 21
  },
  {
    id: "basics.pronouns",
    type: "free_text",
    title: "What pronouns do you use?",
    required: false,
    groupKey: "basics",
    order: 22
  },
  {
    id: "basics.relationshipIntent",
    type: "single_choice",
    title: "What’s your current relationship intent?",
    options: [
      { id: "long_term", label: "Looking for something long-term", value: "long_term" },
      { id: "casual", label: "Looking for something casual", value: "casual" },
      { id: "exploring", label: "Exploring / not sure yet", value: "exploring" }
    ],
    required: true,
    groupKey: "basics",
    order: 23
  },
  {
    id: "basics.genderIdentities",
    type: "multi_choice",
    title: "How do you describe your gender identity?",
    required: true,
    groupKey: "basics",
    order: 24
  },
  {
    id: "basics.sexualOrientations",
    type: "multi_choice",
    title: "How do you describe your sexual orientation?",
    required: true,
    groupKey: "basics",
    order: 25
  },
  {
    id: "basics.relationshipStyles",
    type: "multi_choice",
    title: "What relationship styles fit you?",
    required: true,
    groupKey: "basics",
    order: 26
  },
  {
    id: "location.city",
    type: "free_text",
    title: "Which city are you based in?",
    required: true,
    groupKey: "location",
    order: 30
  },
  {
    id: "location.postalCode",
    type: "free_text",
    title: "Postal or ZIP code",
    required: false,
    groupKey: "location",
    order: 31
  },
  {
    id: "location.coordinates",
    type: "free_text",
    title: "Coordinates (optional, improves distance accuracy)",
    description: "Lat/long if you want us to be precise.",
    required: false,
    groupKey: "location",
    order: 32
  },
  {
    id: "location.willingToTravelKm",
    type: "number",
    title: "How far are you willing to travel? (km)",
    required: false,
    groupKey: "location",
    order: 33
  },
  {
    id: "location.availability.timezone",
    type: "free_text",
    title: "What’s your timezone?",
    required: true,
    groupKey: "availability",
    order: 34
  },
  {
    id: "location.availability.typicalWeek",
    type: "multi_choice",
    title: "What does a typical week look like?",
    description: "List windows or days you’re usually free.",
    required: false,
    groupKey: "availability",
    order: 35
  },
  {
    id: "location.availability.budget",
    type: "single_choice",
    title: "What’s your usual budget for plans?",
    options: [
      { id: "$", label: "$", value: "$" },
      { id: "$$", label: "$$", value: "$$" },
      { id: "$$$", label: "$$$", value: "$$$" },
      { id: "$$$$", label: "$$$$", value: "$$$$" }
    ],
    required: false,
    groupKey: "availability",
    order: 36
  },
  {
    id: "preferences.ageMin",
    type: "number",
    title: "Preferred minimum age",
    required: false,
    groupKey: "preferences",
    order: 40
  },
  {
    id: "preferences.ageMax",
    type: "number",
    title: "Preferred maximum age",
    required: false,
    groupKey: "preferences",
    order: 41
  },
  {
    id: "preferences.values",
    type: "multi_choice",
    title: "What values matter most to you?",
    required: false,
    groupKey: "preferences",
    order: 42
  },
  {
    id: "preferences.interests",
    type: "multi_choice",
    title: "What interests or hobbies should we know?",
    required: false,
    groupKey: "preferences",
    order: 43
  },
  {
    id: "dealbreakers.mustNot",
    type: "multi_choice",
    title: "Any hard dealbreakers or must-not-haves?",
    required: false,
    groupKey: "dealbreakers",
    order: 50
  },
  {
    id: "dealbreakers.lifestyle.smoking",
    type: "single_choice",
    title: "How do you feel about smoking?",
    options: [
      { id: "no", label: "No", value: "no" },
      { id: "sometimes", label: "Sometimes", value: "sometimes" },
      { id: "yes", label: "Yes", value: "yes" }
    ],
    required: true,
    groupKey: "dealbreakers",
    order: 51
  },
  {
    id: "dealbreakers.lifestyle.drinking",
    type: "single_choice",
    title: "How do you feel about drinking?",
    options: [
      { id: "no", label: "No", value: "no" },
      { id: "sometimes", label: "Sometimes", value: "sometimes" },
      { id: "yes", label: "Yes", value: "yes" }
    ],
    required: true,
    groupKey: "dealbreakers",
    order: 52
  },
  {
    id: "dealbreakers.lifestyle.wantsKids",
    type: "single_choice",
    title: "Do you want kids?",
    options: [
      { id: "yes", label: "Yes", value: "yes" },
      { id: "no", label: "No", value: "no" },
      { id: "open", label: "Open", value: "open" }
    ],
    required: true,
    groupKey: "dealbreakers",
    order: 53
  },
  {
    id: "dealbreakers.safety",
    type: "multi_choice",
    title: "Any safety preferences or boundaries?",
    required: false,
    groupKey: "dealbreakers",
    order: 54
  },
  {
    id: "media.photos",
    type: "multi_choice",
    title: "Add photo URLs (up to 10)",
    required: false,
    groupKey: "media",
    order: 60
  },
  {
    id: "review.matchmakingConsent",
    type: "boolean",
    title: "Do you consent to matchmaking?",
    required: true,
    groupKey: "consent",
    order: 70
  },
  {
    id: "review.verificationConsent",
    type: "boolean",
    title: "Do you consent to verification?",
    required: true,
    groupKey: "consent",
    order: 71
  },
  {
    id: "review.videoCheckOk",
    type: "boolean",
    title: "Are you open to a quick video check if a match requests it?",
    description: "You can always decline later.",
    required: false,
    groupKey: "consent",
    order: 72
  },
  {
    id: "review.notesForMatchmaker",
    type: "free_text",
    title: "Anything you want the matchmaker to know?",
    required: false,
    groupKey: "consent",
    order: 73
  }
];

export interface ConversationStep {
  id: string;
  title: string;
  description?: string;
  questionIds: IntakeQuestionId[];
  nextStepId?: string;
}

// Suggested conversational grouping; order matches intakeQuestions ordering.
export const conversationSteps: ConversationStep[] = [
  {
    id: "intro-account",
    title: "First, let's confirm how to reach you.",
    questionIds: ["account.email", "account.phone", "account.otpConsent"],
    nextStepId: "basics"
  },
  {
    id: "basics",
    title: "Tell us about you and what you’re looking for.",
    questionIds: [
      "basics.displayName",
      "basics.relationshipIntent",
      "basics.pronouns",
      "basics.birthdate",
      "basics.genderIdentities",
      "basics.sexualOrientations",
      "basics.relationshipStyles"
    ],
    nextStepId: "location"
  },
  {
    id: "location",
    title: "Where and how you date.",
    questionIds: [
      "location.city",
      "location.postalCode",
      "location.coordinates",
      "location.willingToTravelKm",
      "location.availability.timezone",
      "location.availability.typicalWeek",
      "location.availability.budget"
    ],
    nextStepId: "preferences"
  },
  {
    id: "preferences",
    title: "What you’re hoping to find.",
    questionIds: [
      "preferences.ageMin",
      "preferences.ageMax",
      "preferences.values",
      "preferences.interests"
    ],
    nextStepId: "dealbreakers"
  },
  {
    id: "dealbreakers",
    title: "Boundaries and dealbreakers.",
    questionIds: [
      "dealbreakers.mustNot",
      "dealbreakers.lifestyle.smoking",
      "dealbreakers.lifestyle.drinking",
      "dealbreakers.lifestyle.wantsKids",
      "dealbreakers.safety"
    ],
    nextStepId: "media"
  },
  {
    id: "media",
    title: "Photos and verification.",
    questionIds: ["media.photos"],
    nextStepId: "consent"
  },
  {
    id: "consent",
    title: "Final consent and notes.",
    questionIds: [
      "review.matchmakingConsent",
      "review.verificationConsent",
      "review.videoCheckOk",
      "review.notesForMatchmaker"
    ]
  }
];
