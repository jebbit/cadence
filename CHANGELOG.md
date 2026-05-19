# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] — 2026-05-19

### Added

- Initial release. MCP server (`cadence-mcp`) over stdio, backed by local SQLite.
- 18 tools covering the full daily-planner lifecycle: `start_day`, `end_day`,
  `add_task`, `check_off`, `carry_over`, `confirm_carried`, `confirm_completed`,
  `drop_task`, `update_task`, `get_today`, `get_progress`, `get_velocity`,
  `search_tasks`, `record_pattern`, `get_patterns`, `get_jira_assigned`,
  `get_slack_followups`, `get_github_review_requests`.
- Idempotent `start_day` per local day; 6-hour suppression on forgotten check-offs.
- Rule-based pattern extractor: category completion rate, source carry rate,
  and size-estimate-vs-actual drift. Supersedes older same-key patterns.
- `install-skill` subcommand — copies four slash commands (`/plan-today`,
  `/checkin`, `/checkoff`, `/wrap-up`) into `~/.claude/commands/` and injects
  the proactive-behavior snippet into `~/.claude/CLAUDE.md`.
- Reproducible seed script (`pnpm seed`) producing 14 days of fake history.
- Vitest suite — 25 tests covering domain helpers, tool contracts, and
  start_day idempotency + forgotten-task suppression.

[Unreleased]: https://github.com/ofrusch/cadence/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/ofrusch/cadence/releases/tag/v0.1.0
