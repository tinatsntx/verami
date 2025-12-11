export type IdentityVerificationCopy = {
  stepTitle: string;
  stepBody: string;
  primaryCtaLabel: string;
  privacyNote: string;
  variants: {
    selfiePlusId: string;
    phoneFirst: string;
  };
  hints: {
    duration: string;
    acceptedDocs: string;
  };
  errors: {
    unreadableId: string;
    selfieMismatch: string;
    generic: string;
  };
  secondaryActions: {
    saveAndFinishLater: string;
    tryAnotherDocument: string;
  };
};

export const identityVerificationCopy: IdentityVerificationCopy = {
  stepTitle: "Quick safety check",
  stepBody:
    "We’ll verify you’re a real person to keep everyone safe. It usually takes under a minute.",
  primaryCtaLabel: "Start verification",

  privacyNote:
    "Your data is encrypted and used only for verification, then securely stored according to our policy.",

  variants: {
    selfiePlusId:
      "You’ll take a quick selfie and show a government-issued ID. We’ll guide you step by step.",
    phoneFirst:
      "We’ll start with a quick phone check, then confirm your ID if needed."
  },

  hints: {
    duration: "This usually takes under a minute.",
    acceptedDocs:
      "You can use a driver’s license, passport, or other government-issued photo ID."
  },

  errors: {
    unreadableId:
      "We couldn’t read your ID. Let’s try again in better lighting and make sure all corners are visible.",
    selfieMismatch:
      "We couldn’t confirm that the selfie matches your ID. Let’s try one more time and keep your face centered and well lit.",
    generic:
      "Something went wrong during verification. Please try again in a moment."
  },

  secondaryActions: {
    saveAndFinishLater: "Save and finish later",
    tryAnotherDocument: "Try another document"
  }
};
