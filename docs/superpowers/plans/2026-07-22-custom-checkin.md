# ATTENTION State Check-in Customization Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade the existing MV3 extension into a configurable, offline ATTENTION check-in with fixed daily reminders and editable history.

**Architecture:** Keep the current framework-free Chromium extension. Put deterministic schema, migration, scheduling, and export logic in `core.js`; wrap Chrome sync/local storage in `storage.js`; keep the service worker event-driven and rebuild one-shot local-time alarms idempotently.

**Tech Stack:** Manifest V3, plain HTML/CSS/JavaScript, Chrome Extension APIs, Node built-in test runner.

## Global Constraints

- Chrome and Edge compatible; no server, account, network, telemetry, React, Electron, or large framework.
- Settings live in `chrome.storage.sync`; records and completion state live in `chrome.storage.local`.
- Reminder scheduling uses `chrome.alarms`, never a persistent timer.
- Existing `entries` remain untouched after idempotent migration into versioned records.
- All record values are stored by stable item ID together with name/type/min/max snapshots.

---

### Task 1: Shared schema, migration, scheduling, and export logic

**Files:** Create `core.js`, `storage.js`, `tests/core.test.js`, `package.json`.

- [x] Write failing tests for defaults, legacy migration, local-day slot keys, next alarm time, record snapshots, and CSV escaping.
- [x] Run `npm test` and confirm failure because the core module is absent.
- [x] Implement the smallest pure functions and storage wrapper needed by the tests.
- [x] Run `npm test` and confirm all tests pass.

### Task 2: MV3 background lifecycle and entry points

**Files:** Modify `background.js`, `manifest.json`; test through pure scheduling helpers and syntax checks.

- [x] Replace interval scheduling with one one-shot alarm per enabled reminder.
- [x] Add startup/install rebuild, completion-slot suppression, notification click/button handling, snooze alarms, and action context menus.
- [x] Restrict permissions to alarms, storage, notifications, and contextMenus.

### Task 3: Dynamic check-in UI

**Files:** Modify `checkin.html`, `checkin.js`, `styles.css`.

- [x] Render enabled score/text items from sync settings.
- [x] Require a score selection, allow blank text, show local date/time, save immutable item snapshots, mark the scheduled slot complete, and close.
- [x] Add 10-minute snooze and cancel actions.

### Task 4: Options and history

**Files:** Create `options.html`, `options.js`; modify `stats.html`, `stats.js`, `popup.html`, `popup.js`, `styles.css`.

- [x] Add item create/edit/delete/enable/drag-reorder/max controls and reminder create/edit/delete/enable controls.
- [x] Add daily history/detail rendering, editing, deletion, JSON export, and normalized CSV export.
- [x] Add toolbar and context-menu routes for check-in, today's records, and settings.

### Task 5: Documentation and verification

**Files:** Create `README.md`, `REUSE_REPORT.md`, `PROJECT_MEMORY.md`, `VERIFICATION_REPORT.md`.

- [x] Document unpacked installation, reminders, custom items, history editing, migration, and export.
- [x] Run tests, JavaScript syntax checks, manifest/reference validation, and a requirement checklist.
- [x] Record results and any browser-only manual verification limitation.
