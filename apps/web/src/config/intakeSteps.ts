import type { Step } from "../components/StepIndicator";

export const intakeSteps: Step[] = [
  { id: "account", title: "Account", description: "Required contact verification", path: "/intake/account" },
  { id: "basics", title: "Basics", description: "Identity, age, and intent", path: "/intake/basics" },
  { id: "location", title: "Location", description: "Where you are and when you are free", path: "/intake/location" },
  { id: "preferences", title: "Preferences", description: "Values, interests, and optional politics", path: "/intake/preferences" },
  { id: "dealbreakers", title: "Boundaries", description: "Lifestyle, safety, and must-nots", path: "/intake/dealbreakers" },
  { id: "media", title: "Photos & trust", description: "Profile photos plus selfie review", path: "/intake/media" },
  { id: "review", title: "Review", description: "Confirm, consent, and submit", path: "/intake/review" },
  { id: "rcfa", title: "RCFA", description: "Quick readiness check-in", path: "/intake/rcfa" },
  { id: "chemistry", title: "Chemistry", description: "Optional photo-based polish", path: "/intake/chemistry" },
];
