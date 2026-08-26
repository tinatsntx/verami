export const launchCopy = {
  launchGate: {
    loading: {
      title: "Checking availability…",
      body: "One moment—we’re confirming access to the Texas beta.",
      helper: "If you’re using a VPN, turn it off and try again.",
    },
    eligible: {
      badge: "Public Beta",
      title: "You’re in the Texas beta.",
      body: "Let’s get you set up. A quick guided intake + safety check, then you’re ready for matches.",
      primaryCta: "Continue",
      secondaryLink: "Outside Texas? Join the waitlist instead.",
    },
    ineligible: {
      title: "We couldn’t open access here yet.",
      body: "Verami’s beta is open across Texas. This location is outside Texas, so you can join the nationwide waitlist for a future opening.",
      primaryCta: "Outside Texas: join the waitlist",
      secondaryCta: "Re-check access",
      reassurance: "The Texas beta is open statewide; the waitlist is for future openings outside Texas.",
      uncertainTitle: "Let’s confirm your Texas access",
      uncertainBody: "We could not confirm your location yet. Retry precise location or use the ZIP check, and we’ll keep the access decision open while we verify it.",
    },
    error: {
      title: "We couldn’t check your location.",
      body: "Please try again in a moment.",
      primaryCta: "Try again",
      secondaryCta: "Re-check access",
    },
  },
  waitlist: {
    header: {
      title: "Join the waitlist",
      subhead: "The Texas beta is open statewide. If you’re outside Texas, we’ll email you when Verami opens in your area.",
    },
    fields: {
      email: {
        label: "Email",
        placeholder: "you@example.com",
        error: "Please enter a valid email.",
      },
      zip: {
        label: "ZIP code",
        placeholder: "78701",
        helper: "Used only to understand where to reach you about access.",
        error: "Please enter a valid ZIP code.",
      },
      intent: {
        label: "What are you looking for?",
        options: ["Serious partnership", "Dating intentionally", "Not sure yet"] as const,
        helper: "This helps us improve the member experience.",
        error: "Choose the option that fits best.",
      },
      consent: {
        label: "Email me when Verami launches near me.",
        helper: "Unsubscribe anytime.",
        error: "Please agree before joining the email waitlist.",
      },
    },
    submit: {
      idle: "Join the waitlist",
      loading: "Saving…",
    },
    success: {
      title: "You’re on the list ✅",
      body: "We’ll email you when Verami opens in your area outside Texas.",
      shareTitle: "Want Verami in your city sooner?",
      shareBody: "Share this link with a friend.",
      copyButton: "Copy link",
      copyToast: "Link copied.",
      secondaryCta: "Re-check eligibility",
    },
    errors: {
      rateLimited: "Too many attempts. Please try again in a few minutes.",
      network: "Something went wrong. Please try again.",
      duplicate: "You’re already on the waitlist—nice. We’ll email you when we launch.",
      texasAvailable: "Texas access is open. Taking you back to the launch gate to continue.",
    },
  },
  guard: {
    title: "Let’s restore your access",
    body: "Verami’s beta is open across Texas. If your access looks wrong, return to the launch gate and re-check your location.",
    outsideBody: "This location is outside Texas. You can join the waitlist for a future regional opening, or re-check your location if that looks wrong.",
    primaryCta: "Go to Launch Gate",
    secondaryCta: "Outside Texas waitlist",
  },
  verification: {
    phone: {
      title: "Verify your number",
      body: "This helps protect the community and keeps accounts real.",
      button: "Send code",
      helper: "Didn’t get it? Resend in 30s.",
      error: "That code didn’t match. Try again.",
    },
    selfie: {
      title: "Quick selfie check",
      body: "Upload a clear selfie so we can verify you’re a real person.",
      bullets: ["Good lighting helps", "No sunglasses, please", "You can retake it"] as const,
      pending: "Reviewing your selfie…",
      approved: "Verified ✅ You’re all set.",
      rejected: "We couldn’t verify that photo. Please try a clearer selfie.",
      cta: "Try again",
    },
    postVerification: {
      title: "You’re ready",
      body: "Your profile is active in the Texas beta. Next: explore matches.",
      primaryCta: "See matches",
      secondaryCta: "Edit my profile",
    },
  },
} as const;

export type LaunchCopy = typeof launchCopy;
