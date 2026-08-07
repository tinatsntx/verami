export const launchCopy = {
  launchGate: {
    loading: {
      title: "Checking availability…",
      body: "One moment—we’re confirming whether Verami is live in your area.",
      helper: "If you’re using a VPN, turn it off and try again.",
    },
    eligible: {
      badge: "Public Beta",
      title: "You’re in the Dallas–Fort Worth beta.",
      body: "Let’s get you set up. A quick guided intake + safety check, then you’re ready for matches.",
      primaryCta: "Continue",
      secondaryLink: "Not in DFW? Join the waitlist instead.",
    },
    ineligible: {
      title: "We’re not live in your area yet.",
      body: "Verami is rolling out city-by-city. Join the waitlist and we’ll email you the moment your area opens.",
      primaryCta: "Join the waitlist",
      secondaryCta: "Re-check eligibility",
      reassurance: "No invite codes. Just a phased rollout.",
    },
    error: {
      title: "We couldn’t check your location.",
      body: "Please try again in a moment.",
      primaryCta: "Try again",
      secondaryCta: "Join the waitlist instead",
    },
  },
  waitlist: {
    header: {
      title: "Join the waitlist",
      subhead: "We’ll email you when Verami opens in your area.",
    },
    fields: {
      email: {
        label: "Email",
        placeholder: "you@example.com",
        error: "Please enter a valid email.",
      },
      zip: {
        label: "ZIP code",
        placeholder: "75201",
        helper: "Used only to notify you when your area opens.",
        error: "Please enter a valid ZIP code.",
      },
      intent: {
        label: "What are you looking for?",
        options: ["Serious partnership", "Dating intentionally", "Not sure yet"] as const,
        helper: "This helps us prioritize cities and improve matchmaking.",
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
      body: "We’ll email you as soon as Verami opens in your area.",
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
    },
  },
  guard: {
    title: "Not live here yet",
    body: "Verami is currently activated in Dallas–Fort Worth only. Join the waitlist and we’ll notify you when your area opens.",
    primaryCta: "Go to Launch Gate",
    secondaryCta: "Join waitlist",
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
      body: "Your profile is active in the Dallas–Fort Worth beta. Next: explore matches.",
      primaryCta: "See matches",
      secondaryCta: "Edit my profile",
    },
  },
} as const;

export type LaunchCopy = typeof launchCopy;
