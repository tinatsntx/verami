# Render Architecture

This document captures the Render project layout, service inventory, domain mappings, and environment group notes. It is documentation-only and contains no secrets.

## Project Structure

- Verami - Production
- Verami - Archive

## Service Rename Mapping

| Old name | New display name |
| --- | --- |
| duet-concierge | Verami API |
| codex-backend | Verami Backend (Codex) |
| duet-concierge-db | Verami Postgres |
| verami-intake-web | Verami Intake Web |
| verami-landing | Verami Landing |
| verami-intake-web-old | Archived - Intake Web Old |

## Service Inventory (Production)

Note: onrender.com URLs are immutable; custom domains are the public interface.

| Service name | Type | Custom domain mapping | Notes |
| --- | --- | --- | --- |
| Verami API | web | api.verami.app | Do not rename service; may break internal hostnames. |
| Verami Intake Web | web | intake.verami.app | Do not rename service; may break internal hostnames. |
| Verami Backend (Codex) | web | none | Do not rename service; may break internal hostnames. |
| Verami Landing | static | verami.app, www.verami.app | Do not rename service; may break internal hostnames. |
| Verami Postgres | db | none | Do not rename service; may break internal hostnames. |

## Domain Map

- verami.app + www.verami.app -> Verami Landing
- intake.verami.app -> Verami Intake Web
- api.verami.app -> Verami API

## Environment Group

- Global env group name: global
- Scoped to: Verami - Production -> Production
- Linked services: Verami API, Verami Backend (Codex), Verami Landing, Verami Intake Web
- Operational rule: service-level env vars override env-group vars; deleting service-level vars can change runtime behavior.
