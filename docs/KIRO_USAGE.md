# How Kiro was used (factual log)

- **Kiro IDE agent** built the backend, tests and live checks in this repository.
- **Specs** (`.kiro/specs/`): `web-document-workflow` (requirements, design, tasks), `verifiable-delivery` (requirements, design, tasks) and `android-companion` (paused). Tests are named after spec requirements (R1..R7).
- **Steering** (`.kiro/steering/`): product honesty rules, architecture, security/privacy, testing, UI conventions, notifications. Concrete effects: every delivery surface is labelled, org scoping and 404-on-denied are tested, no document content in logs.
- **Hooks** (`.kiro/hooks/`): `tests-after-task` (runs `npm test` after a spec task) and `migration-review` (agent review of new migrations). Both were created late in the build and are only active from the next session start, so they have not been observed firing. Treat them as configured, not proven.
- **Sub-agent:** one bounded delegation (the web transmission report, public verify page and live delivery view, owning only `web/`). Its output was reviewed, built, and rendered in a browser; the render exposed a login-redirect bug in the existing app that was then fixed.
- **Property-based tests** (fast-check): canonical JSON, backoff bounds, file-type detection, extractor safety, audit-chain tamper detection.
- **Not used:** Kiro CLI, Kiro Crew, MCP servers, Kiro powers.
