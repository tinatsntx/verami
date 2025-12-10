export type IntakeQuestionType =
  | "singleChoice"
  | "multiSelect"
  | "scale"
  | "shortText"
  | "matrix";

export interface IntakeOption {
  label: string;
}

export interface IntakeScaleLabels {
  [value: number]: string;
}

export interface IntakeMatrixDefinition {
  columns: string[];
  rows: string[];
}

export interface IntakeQuestionBase {
  id: string;
  label: string;
  type: IntakeQuestionType;
  helperText?: string;
}

export interface SingleChoiceQuestion extends IntakeQuestionBase {
  type: "singleChoice";
  options: IntakeOption[];
}

export interface MultiSelectQuestion extends IntakeQuestionBase {
  type: "multiSelect";
  options: IntakeOption[];
  maxSelected?: number;
}

export interface ScaleQuestion extends IntakeQuestionBase {
  type: "scale";
  min: number;
  max: number;
  scaleLabels?: IntakeScaleLabels;
}

export interface ShortTextQuestion extends IntakeQuestionBase {
  type: "shortText";
  placeholder?: string;
}

export interface MatrixQuestion extends IntakeQuestionBase {
  type: "matrix";
  matrix: IntakeMatrixDefinition;
}

export type IntakeQuestion =
  | SingleChoiceQuestion
  | MultiSelectQuestion
  | ScaleQuestion
  | ShortTextQuestion
  | MatrixQuestion;

export const readinessAndAlignmentQuestions: IntakeQuestion[] = [
  {
    id: "relationshipStatus",
    label: "What best describes your current relationship status?",
    type: "singleChoice",
    options: [
      { label: "Single and not dating" },
      { label: "Single and casually dating" },
      { label: "Single and actively looking for a long-term relationship" },
      { label: "In a situationship" },
      { label: "Recently ended a serious relationship (last 6 months)" },
      { label: "Other" }
    ]
  },
  {
    id: "relationshipGoal12Months",
    label: "In the next 12 months, what are you genuinely hoping to find?",
    type: "multiSelect",
    options: [
      { label: "A long-term, committed relationship" },
      { label: "Something serious but I’m open on the exact shape" },
      { label: "A 'let’s see where it goes,' but with emotionally mature people" },
      { label: "Casual dating only" },
      { label: "I’m honestly not sure yet" },
      { label: "I mostly want to work on myself right now" }
    ]
  },
  {
    id: "emotionalAvailability",
    label: "How emotionally available do you feel right now?",
    type: "scale",
    min: 1,
    max: 5,
    scaleLabels: {
      1: "1 – I’m pretty closed off right now",
      2: "2 – I’m guarded, but trying",
      3: "3 – I’m somewhat available, with some walls",
      4: "4 – I’m mostly available and open",
      5: "5 – I feel truly ready and available"
    }
  },
  {
    id: "datingBandwidth",
    label: "Realistically, how much time and energy can you give to dating each week right now?",
    type: "singleChoice",
    options: [
      { label: "Less than 1 hour" },
      { label: "1–2 hours" },
      { label: "3–4 hours" },
      { label: "5–7 hours" },
      { label: "8+ hours" },
      { label: "I honestly don’t know" }
    ]
  },
  {
    id: "datingAppsExperience",
    label: "Which sentence feels closest to your experience with dating apps lately?",
    type: "singleChoice",
    options: [
      { label: "I’m actively using them and mostly having good experiences." },
      { label: "I’m using them, but it feels like a second job." },
      { label: "I open them, swipe a bit, then feel drained and close them." },
      { label: "I’ve basically stopped using them because they make me feel awful." },
      { label: "I’ve never really used dating apps." }
    ]
  },
  {
    id: "relationshipWork",
    label: "Have you done any intentional 'relationship work' on yourself?",
    type: "multiSelect",
    options: [
      { label: "Individual therapy" },
      { label: "Couples therapy (current or past)" },
      { label: "Coaching or workshops about relationships" },
      { label: "Books/podcasts/courses I’ve actually applied" },
      { label: "Honest conversations with friends/mentors about my patterns" },
      { label: "Not really, not yet" }
    ]
  },
  {
    id: "selfPatternReflection",
    label: "Thinking about your last 1–3 romantic situations, what’s one pattern you notice in yourself?",
    type: "shortText",
    placeholder: "For example: I ignore red flags, I move too fast, I avoid conflict, etc."
  },
  {
    id: "growthAreas",
    label: "Which areas are you actively trying to grow in right now?",
    type: "multiSelect",
    options: [
      { label: "Communicating more clearly and directly" },
      { label: "Setting and respecting my own boundaries" },
      { label: "Choosing people who are actually available" },
      { label: "Handling conflict in a healthier way" },
      { label: "Trusting myself and my intuition more" },
      { label: "Slowing down instead of rushing into things" },
      { label: "Letting people in instead of keeping distance" },
      { label: "Other" },
      { label: "I’m not sure yet" }
    ]
  },
  {
    id: "partnerValues",
    label: "Which of these matter most in a long-term partner for you? (Pick up to 5.)",
    type: "multiSelect",
    maxSelected: 5,
    options: [
      { label: "Emotional self-awareness" },
      { label: "Kindness and empathy" },
      { label: "Humor / playfulness" },
      { label: "Ambition / drive" },
      { label: "Stability / reliability" },
      { label: "Curiosity / love of learning" },
      { label: "Shared worldview or spirituality" },
      { label: "Shared cultural background" },
      { label: "Desire for kids" },
      { label: "Lifestyle compatibility (social life, travel, etc.)" },
      { label: "Financial responsibility" },
      { label: "Sexual compatibility" },
      { label: "Other" }
    ]
  },
  {
    id: "dealbreakers",
    label: "Which of these would be a hard dealbreaker for you?",
    type: "multiSelect",
    options: [
      { label: "Doesn’t want the same level of commitment I do" },
      { label: "Wants kids / doesn’t want kids (opposite of me)" },
      { label: "Very different values around money" },
      { label: "Very different values around substances (alcohol, drugs, etc.)" },
      { label: "Very different views on politics or social issues" },
      { label: "Not emotionally self-aware / unwilling to work on themselves" },
      { label: "Poor communication or conflict style" },
      { label: "Unwilling to consider therapy or self-reflection" },
      { label: "Other" },
      { label: "I don’t really know my dealbreakers yet" }
    ]
  },
  {
    id: "paceOfDating",
    label: "When you start seeing someone new, how quickly do you like things to move?",
    type: "singleChoice",
    options: [
      { label: "Very slowly – weeks of chatting before meeting" },
      { label: "Slowly – I like to message a bit, then meet" },
      { label: "Steady – I’m happy to meet fairly soon and see" },
      { label: "Fast – I’d rather meet quickly and decide" },
      { label: "It really depends on the person and context" }
    ]
  },
  {
    id: "aiComfortMatrix",
    label: "How do you feel about AI helping with each of these?",
    type: "matrix",
    matrix: {
      columns: [
        "Not okay at all",
        "Hesitant",
        "Neutral",
        "Open to it",
        "Very okay with it"
      ],
      rows: [
        "Helping me clarify what I actually want in a relationship",
        "Spotting patterns in my past dating behavior",
        "Suggesting questions or topics I could bring up on a date",
        "Giving me a little feedback after dates based on what I share",
        "Suggesting draft messages that I can edit before sending",
        "Choosing who I should and shouldn’t be matched with"
      ]
    }
  },
  {
    id: "postDateNudges",
    label:
      "If this app occasionally nudged you with short, reflective questions after dates (for example: 'How did you feel leaving this date?' 'Did this person respect your boundaries?'), how would you feel?",
    type: "singleChoice",
    options: [
      { label: "I would love that — I want that kind of support" },
      { label: "I’d be mostly into it, as long as it’s not pushy" },
      { label: "I’m neutral / not sure" },
      { label: "I’d probably ignore it" },
      { label: "I would dislike that and want it turned off" }
    ]
  },
  {
    id: "productNonNegotiable",
    label: "What is one thing you absolutely do NOT want a dating app (or its AI) to do?",
    type: "shortText",
    placeholder:
      "For example: message people without my approval, create fake photos, judge me harshly, etc."
  },
  {
    id: "definitionOfSuccess",
    label:
      "In one sentence, what would make you say, “This app was actually good for me,” even if you didn’t meet your person right away?",
    type: "shortText"
  }
];
