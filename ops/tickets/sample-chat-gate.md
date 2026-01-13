---
title: "Chat gate copy refresh"
problem: "Users reach the chat gate and do not understand the photo verification requirement."
goal: "Increase photo verification completion by clarifying the chat gate messaging."
scope:
  - Update chat gate copy and add a short checklist
  - Add a link to verification help
out_of_scope:
  - Changing verification logic or thresholds
  - New backend endpoints
constraints:
  - Use existing design system components
dependencies:
  - Copy approval
acceptance_criteria:
  - Chat gate shows new copy for unverified users
  - Verification help link opens /help/verification
test_plan:
  - Manual: open chat as an unverified user and confirm copy
  - Manual: click help link and confirm the page loads
---
# Notes
Keep tone supportive and short.
