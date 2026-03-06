import type { Step } from "../components/StepIndicator";

export const intakeSteps: Step[] = [
  { id: "account", title: "Account", description: "Verify email & contact", path: "/intake/account" },
  { id: "basics", title: "Basics", description: "DOB, height, intent", path: "/intake/basics" },
  { id: "location", title: "Location", description: "City, zip & availability", path: "/intake/location" },
  { id: "preferences", title: "Preferences", description: "Values, interests, optional politics", path: "/intake/preferences" },
  { id: "dealbreakers", title: "Deal-breakers", description: "Lifestyle & safety", path: "/intake/dealbreakers" },
  { id: "media", title: "Media", description: "Photos & identity", path: "/intake/media" },
  { id: "review", title: "Review & Consent", description: "Confirm & submit", path: "/intake/review" },
  { id: "chemistry", title: "Chemistry", description: "Curated match drops", path: "/intake/chemistry" },
];
