Manual QA checklist for StakesPage:
- Navigate to /stakes while logged in; verify default fields prefill your user id.
- Start a stake with a known match + counterpart; ensure PayPal authorization succeeds and status updates.
- Cancel with grace and confirm status reflects "failed" + ruleOutcome "grace_cancel".
- Error handling: break a required field and verify the red error text appears.
