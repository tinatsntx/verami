# Verami — refined iPhone experience

September 13, 2026. Actual native simulator captures, preserving the website’s original logo and indigo/coral colors. People, portraits, and conversations in these screens are clearly labeled fictional preview content. Real member accounts continue to use their own photographs.

| Today: one clear next action | A person to get to know |
| --- | --- |
| ![Today with a personal photo and direct reply](screenshots/refined-today.png) | ![Profile with a persistent conversation action](screenshots/refined-profile.png) |

| Your story and account | Preferences, one section at a time |
| --- | --- |
| ![Organized account screen](screenshots/refined-you.png) | ![Expandable preferences overview](screenshots/refined-preferences.png) |

Today highlights the current conversation and provides a direct reply action. Profiles pair photography with the member’s own story, interests, and categorical introduction notes; the conversation button remains reachable while scrolling. The account screen brings preferences forward, separates account controls, and removes the duplicated membership summary.

Editing keeps explicit Save and Cancel actions, protected preference drafts, conflict handling, and consent boundaries. The story editor adds a live text preview and a two-choice discard alert. Credential verification keeps its send action above the keyboard and its result above the form. Buttons use restrained feedback and honor Reduce Motion.

Additional iPhone 17e captures: [visible verification result](screenshots/refined-verification.png) · [largest accessibility text in dark mode](screenshots/refined-large-text-dark.png). At the largest text setting, content expands vertically and remains scrollable; the Add credential action remains reachable.

The final local simulator suite passed all 39 tests (26 unit/network and 13 UI scenarios) in `TestResults/DesignFinalSuite.xcresult`. It covers Today’s direct reply without sending, profile Save and discard protection, preference Save/discard, credential creation/verification/removal with the keyboard open, onboarding resume, communications, membership, date planning, and large-text dark mode. Manual iPhone Air review confirms the gallery layouts. The unsigned Release archive succeeded at `Archives/Verami-Design-Polish.xcarchive`; this is simulator/design evidence, not signed-device release acceptance.

[Preview portrait asset paths and generation prompts](PREVIEW-PORTRAITS.md) · [Account behavior and release requirements](../../../docs/MEMBER-CAPABILITIES.md) · [Journey release evidence](JOURNEY-RELEASE.md)
