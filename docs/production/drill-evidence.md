# Drill Evidence Ledger

Use this ledger to record each required Phase 2.5 drill in staging or another production-like environment.

| Drill | Operator | Timestamp | Trigger | Action taken | Visible state change | Customer-facing effect | Recovery evidence | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Verification vendor outage |  |  |  |  |  |  |  | Pending |
| Report spike |  |  |  |  |  |  |  | Pending |
| Waitlist-only mode |  |  |  |  |  |  |  | Pending |
| Worker / cron stopped |  |  |  |  |  |  |  | Pending |
| Mistaken invite flood |  |  |  |  |  |  |  | Pending |
| Purge backlog |  |  |  |  |  |  |  | Pending |

## Evidence fields

Record at least one concrete reference for every drill:

- admin surface used
- log line or request id
- screenshot path
- audit record id
- job run id
- signoff artifact link

## Exit rule

Do not mark pilot-ready while any required drill remains `Pending` or lacks evidence for trigger, operator action, visible state change, customer effect, and recovery.
