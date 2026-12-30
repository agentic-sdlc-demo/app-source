# -: plan for agentic-sdlc-demo/app-source

| | |
|---|---|
| Design | design.md, beside this plan |
| Stories | Story 1 (Bulk-delete backend API), Story 2 (OpenAPI 3.1 contract), Story 3 (Web API client & App state), Story 4 (Done section UI & confirmation), Story 5 (E2E & latency verification) — Jira keys unassigned (`-`) |
| Repository | agentic-sdlc-demo/app-source (changes on agentic-sdlc/feature/-) |
| Depends on | none |

## Summary

Implement confirmed permanent bulk deletion of all completed tasks (including starred completed tasks) within the active list in `agentic-sdlc-demo/app-source`. The plan adds a composite SQLite index (`idx_tasks_listId_status`), extends `audit()` with allowlisted metadata, adds `DELETE /api/lists/:listId/tasks/completed` (rate-limited, parameterized, no body or UUID runtime validator), documents the endpoint in OpenAPI 3.1, adds `deleteCompletedTasks(listId)` and list/filter-safe state management in `App.tsx`, renders an accessible sibling `"Delete all completed"` control with inline confirmation in `TaskList.tsx`, styles it without clashing with existing `.confirm-delete` spacing, and adds unit, API, query-plan, security, latency, and Playwright E2E tests.

## Changes

| File | Change | Story |
|---|---|---|
| `server/src/schema.sql` | Add idempotent composite index `CREATE INDEX IF NOT EXISTS idx_tasks_listId_status ON tasks(listId, status);` (applied automatically on boot by `server/src/db.ts`). | Story 1 |
| `server/src/middleware/audit.ts` | Export `AuditMeta = { deletedCount?: number }` and extend `audit(action: string, entityId: string, meta?: AuditMeta): void` to include `deletedCount` only when defined, keeping core fields explicit and existing 2-arg callers unchanged. | Story 1 |
| `server/src/routes/tasks.ts` | Register `DELETE /lists/:listId/tasks/completed` with `rateLimit` only (omit `validateBody` and do not UUID-validate `req.params.listId` at runtime so non-existent/SQLi IDs return `404` via parameterized `requireList`). Run parameterized `DELETE FROM tasks WHERE listId = ? AND status = 'done'`, emit `audit("tasks.delete_completed", req.params.listId, { deletedCount: result.changes })`, and return HTTP `200` `{ deletedCount }`. | Story 1 |
| `docs/openapi.yaml` | Add path `/api/lists/{listId}/tasks/completed` (`delete`, tag `tasks`, `operationId: deleteCompletedTasksForList`) with full OpenAPI 3.1 Response Objects (`description` + `content['application/json'].schema.$ref`) for `'200'`, `'404'`, `'429'`, and `'500'`, and add component schema `DeleteCompletedTasksResponse` (`required: [deletedCount]`, `additionalProperties: false`, `integer`, `minimum: 0`). | Story 2 |
| `web/src/api/client.ts` | Export `DeleteCompletedTasksResult` (`{ deletedCount: number }`) and `deleteCompletedTasks(listId: string): Promise<DeleteCompletedTasksResult>` calling `DELETE /api/lists/${listId}/tasks/completed` through existing `handle<T>`. Leave `listTasks(listId, filters)` 2-arg signature unchanged. | Story 3 |
| `web/src/App.tsx` | Add `activeListIdRef` (updated on render and synchronously in `handleSelectList`), `deletingListId` + `deletingListIdRef`, `loadTasksSeqRef` stale-response guard (`loadTasks(options?: { suppressFullPageError?: boolean }): Promise<"ok" \| "stale" \| "error">`), and `loadTasksRef` storing the latest `loadTasks` so post-delete refresh uses current `filters` even if toggled while `DELETE` is in flight. Implement `handleDeleteCompleted()` (wait-for-200, guarded `loadTasksRef.current({ suppressFullPageError: true })`, singular/plural/zero toast, local done-pruning + partial-success toast if refresh returns `"error"`, `404` -> `loadLists()`, non-`404` error toast without stale rollback). Pass `key={activeListId ?? "none"}`, `onDeleteCompleted`, `isDeletingCompleted`, and `isFiltered` to `TaskList`. | Story 3 |
| `web/src/components/TaskList.tsx` | Extend `Props` with optional `onDeleteCompleted?: () => Promise<void> \| void`, `isDeletingCompleted?: boolean`, and `isFiltered?: boolean`. When `done.length > 0`, wrap `<details>` and sibling `<div className="done-actions">` inside `<section className="done-section">` (no button inside `<summary>`). Implement inline confirmation replacing `"Delete all completed"` (extending `TaskRow.tsx`'s `.confirm-delete` pattern) with unfiltered vs. `isFiltered` copy, `handleConfirmDelete` with `try/finally` + local in-flight ref guard, `handleActionsKeyDown` closing on `Escape` when `confirmingDelete && !isDeletingCompleted`, `useEffect` resetting `confirmingDelete` when `done.length === 0`, and ref-guarded focus transitions (`cancelBtnRef` on open; `triggerBtnRef` only on Cancel/Escape). | Story 4 |
| `web/src/styles.css` | Append `.done-section`, `.done-actions`, `.done-confirm`, `.done-confirm-message`, `.done-confirm-buttons`, `:disabled`, and `:focus-visible` rules using existing CSS custom properties (`--danger`, `--accent`, `--fg`, `--muted`). Override `.done-confirm button { margin-left: 0; }` so existing `.confirm-delete button { margin-left: 0.4rem; }` does not stack with `.done-confirm-buttons` flex `gap: 0.4rem` while preserving `TaskRow` styling. | Story 4 |
| `server/tests/tasks.test.ts` | Replace top-level static `import { migrateSchema } from "../src/db"` with dynamic `await import("../src/db")` inside `beforeAll` after `process.env.DB_PATH` is assigned so `db` binds to the temp DB. Add API, audit, `EXPLAIN QUERY PLAN` (`idx_tasks_listId_status`), single-task regression, and 500-task transaction-seeded latency (`< 1000` ms, populating all `NOT NULL` task columns) tests. | Story 1, Story 5 |
| `server/tests/security.test.ts` | Add SQLi-shaped `listId` `404` test, security-header assertion on bulk-delete response, and a `429 rate_limited` `describe` block kept at the very end of the file (without relying on `afterEach` fake-timer advances). | Story 1 |
| `server/tests/docs.test.ts` | Extend OpenAPI delivery assertions to verify `/api/lists/{listId}/tasks/completed` (`delete`, `200` `DeleteCompletedTasksResponse` `$ref`) and `components.schemas.DeleteCompletedTasksResponse` (`deletedCount` integer, `minimum: 0`). | Story 2 |
| `web/tests/client.test.ts` | New: unit tests mocking `global.fetch` for `deleteCompletedTasks(listId)` across `200`, `404`, `429`, `500`, and non-JSON `500` responses. | Story 3 |
| `web/tests/TaskList.test.tsx` | Preserve all 5 existing tests; add tests for visibility, DOM placement outside `<summary>`, unfiltered vs. `isFiltered` copy, Cancel/Escape/Confirm flows, `done.length === 0` reset, double-click guard, `isDeletingCompleted` disabled state, `<details>` disclosure stability, and focus/keyboard handling using existing `@testing-library/react` (`fireEvent`). | Story 4 |
| `web/tests/App.test.tsx` | Add `deleteCompletedTasks: vi.fn()` to the explicit `vi.mock("../src/api/client", ...)` factory; add tests for success/toasts, duplicate-call prevention, `isFiltered` copy, `filters.status === "open"` hiding, filter toggle while `DELETE` is in flight (`loadTasksRef`), list switching mid-confirmation and mid-request, stale `listTasks` responses, post-delete refresh failure fallback, and `404`/`429`/`500`/network error handling. | Story 3, Story 4 |
| `web/e2e/tasklist.spec.ts` | Add Playwright E2E test seeding two lists with open, completed, and starred completed tasks via `request`; after `page.goto("/")`, select seeded List 1 via the list switcher combobox before clicking `"Delete all completed"`, test Cancel (expanding `Done` `<details>` `<summary>` before asserting rows), Confirm, toast + persistence across `page.reload()`, and List 2 isolation (expanding List 2's `Done` `<details>` before asserting rows). | Story 5 |

## Order of work

1. **Schema & audit middleware (Story 1)**: Update `server/src/schema.sql` with `idx_tasks_listId_status` and extend `audit()` in `server/src/middleware/audit.ts` with `AuditMeta`.
2. **Backend bulk-delete route (Story 1)**: Add `DELETE /lists/:listId/tasks/completed` in `server/src/routes/tasks.ts` reusing `rateLimit`, `requireList`, `db.prepare`, and `audit` (omitting `validateBody` and runtime UUID validation).
3. **OpenAPI contract & docs tests (Story 2)**: Add `/api/lists/{listId}/tasks/completed` (full OpenAPI 3.1 Response Objects) and `DeleteCompletedTasksResponse` to `docs/openapi.yaml`; update `server/tests/docs.test.ts`; run `npm run lint:spec`.
4. **Backend API, security & latency tests (Story 1, Story 5)**: Update `server/tests/tasks.test.ts` (dynamic `../src/db` import inside `beforeAll` after `process.env.DB_PATH`, full `NOT NULL` columns for 500-task transaction seed) and `server/tests/security.test.ts` (`429` block placed last without relying on `afterEach` fake-timer advance); run `npm test --workspace=server` and `npm run lint --workspace=server`.
5. **Web API client & client unit tests (Story 3)**: Add `DeleteCompletedTasksResult` and `deleteCompletedTasks` to `web/src/api/client.ts`; create `web/tests/client.test.ts`.
6. **`TaskList` UI, styles & component tests (Story 4)**: Update `web/src/components/TaskList.tsx` (`handleConfirmDelete` with `try/finally` + local in-flight guard, `handleActionsKeyDown` for `Escape`, `done.length === 0` reset, ref-guarded `cancelBtnRef`/`triggerBtnRef` focus transitions) and `web/src/styles.css` (resetting `.done-confirm button` `margin-left: 0` to avoid stacking with flex `gap`); extend `web/tests/TaskList.test.tsx`.
7. **`App` state wiring & App tests (Story 3, Story 4)**: Update `web/src/App.tsx` (`activeListIdRef`, `deletingListId`/`deletingListIdRef`, `loadTasksSeqRef`, `loadTasksRef`, `handleDeleteCompleted`, keyed `<TaskList>`); update `web/tests/App.test.tsx` (adding `deleteCompletedTasks: vi.fn()` to the `vi.mock` factory and adding `isFiltered`, `status="open"`, in-flight filter-toggle, concurrency, and error tests); run `npm test --workspace=web` and `npm run lint --workspace=web`.
8. **Playwright E2E & full verification (Story 5)**: Extend `web/e2e/tasklist.spec.ts` (selecting seeded List 1 via combobox after `page.goto("/")` and expanding `Done` `<details>` before asserting rows); run `npm run lint`, `npm test`, `npm run build`, and execute `BASE_URL=http://localhost:8090 npm run test:e2e --workspace=web` against a built/running server instance.

## Tests

All Vitest unit/API suites extend existing patterns (`supertest` + temp SQLite DB on server; `@testing-library/react` `fireEvent`/`waitFor`/`act` on web — note `@testing-library/user-event` is not installed in `web/package.json`):

- **Story 1 — `server/tests/tasks.test.ts` & `server/tests/security.test.ts`**:
  - Deletes unstarred and starred `status = 'done'` tasks in target list; returns `200 { deletedCount }`; preserves open tasks in target list and all tasks in a second list.
  - Returns `200 { deletedCount: 0 }` when zero completed tasks exist; returns `404 { error: { code: "not_found", message: "List not found" } }` for unknown `listId` with no audit log emitted.
  - Emits one structured JSON audit log (`action: "tasks.delete_completed"`, `entityId: listId`, `deletedCount`, no task titles) while 2-argument callers keep `{ ts, actor, action, entityId }`.
  - `EXPLAIN QUERY PLAN DELETE FROM tasks WHERE listId = ? AND status = 'done'` confirms `idx_tasks_listId_status` is selected.
  - Single-task `DELETE /api/tasks/:id` still returns `204`.
  - `security.test.ts`: SQLi-shaped `listId` (`"'; DROP TABLE tasks; --"`) returns standard `404` without stack traces or table damage; response carries `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Content-Security-Policy`; final `describe` block verifies 61st request returns `429` (`code: "rate_limited"`) using `vi.useFakeTimers({ toFake: ["Date"] })` only to advance past earlier tests' window in `beforeEach` and restoring `vi.useRealTimers()` in `finally` (not relying on `afterEach` advance).
- **Story 2 — `server/tests/docs.test.ts` & `npm run lint:spec`**:
  - `npm run lint:spec` exits with 0 errors and 0 warnings.
  - `GET /docs/openapi.yaml` asserts `paths["/api/lists/{listId}/tasks/completed"].delete` exists, its `'200'` response references `#/components/schemas/DeleteCompletedTasksResponse`, `DeleteCompletedTasksResponse.properties.deletedCount` is `{ type: "integer", minimum: 0 }`, and served YAML matches `docs/openapi.yaml` verbatim.
- **Story 3 — `web/tests/client.test.ts` (new) & `web/tests/App.test.tsx`**:
  - `client.test.ts`: mocks `global.fetch` to verify `DELETE /api/lists/${listId}/tasks/completed`, `200 { deletedCount }`, `ApiError` propagation on `404`/`429`/`500`, and `"unknown_error"` fallback on non-JSON `500`.
  - `App.test.tsx`: with `deleteCompletedTasks: vi.fn()` in the mock factory, verifies active-list call, `loadTasks` re-fetch and singular/plural/zero toasts, duplicate-click prevention, filter change while `DELETE` is in flight refreshing with current filters (`loadTasksRef`), `isFiltered` warning copy when priority/overdue/dueToday is active, hiding `Done` and `"Delete all completed"` when `filters.status === "open"`, confirmation reset on list switch, List B remaining enabled and untouched when List A's delete resolves or rejects mid-flight, stale `listTasks` discard (`loadTasksSeqRef`), post-delete `loadTasks` failure pruning done tasks locally with partial-success toast (no `<ErrorState />`), `404` calling `getLists()`, and `429`/`500`/network error toasts preserving tasks.
- **Story 4 — `web/tests/TaskList.test.tsx`**:
  - All 5 existing renders pass unchanged.
  - Button hidden when `done.length === 0` or `onDeleteCompleted` is omitted; rendered outside `<summary>` inside `<div className="done-actions">` whether `<details>` is collapsed or expanded.
  - Clicking `"Delete all completed"` replaces it with inline confirmation (unfiltered vs. `isFiltered={true}` copy), focuses `"Cancel"`, does not toggle `<details>`, and does not call `onDeleteCompleted`.
  - Clicking `"Cancel"` or pressing `Escape` closes confirmation and restores focus to `"Delete all completed"`; initial render and post-confirm completion do not steal focus.
  - Clicking `"Yes, delete all"` invokes `onDeleteCompleted` once (guarding synchronous double-clicks), resets confirmation in `finally`, and `confirmingDelete` resets if `done` becomes empty.
  - `isDeletingCompleted={true}` disables mounted delete/confirm/cancel buttons and suppresses `Escape`.
  - Keyboard interactions (`Tab`/`Enter`/`Space`/`Escape`) do not toggle `<details>`.
- **Story 5 — `server/tests/tasks.test.ts` & `web/e2e/tasklist.spec.ts`**:
  - `tasks.test.ts`: inside a `db.transaction(...)`, insert 500 `status = 'done'` tasks (plus open tasks) populating all `NOT NULL` columns (`id`, `listId`, `title`, `status`, `priority`, `starred`, `createdAt`, `updatedAt`, plus `dueDate: null`, `completedAt`); call `DELETE /api/lists/:listId/tasks/completed` and assert `200 { deletedCount: 500 }`, open tasks intact, and `performance.now()` elapsed `< 1000` ms.
  - `web/e2e/tasklist.spec.ts`: seed List 1 (open + unstarred done + starred done) and List 2 (open + done) via `request`; `page.goto("/")`; select List 1 via `page.getByRole("combobox")` and `page.getByRole("option")`; click `"Delete all completed"` -> `"Cancel"`, expand `Done` `<summary>`, assert completed and starred-completed rows remain visible; click `"Delete all completed"` -> `"Yes, delete all"`, assert `Done` disappears, status toast shows exact count, open tasks remain; `page.reload()` and confirm permanent deletion; switch to List 2 via combobox, expand List 2's `Done` `<summary>`, and assert List 2's open and completed tasks remain intact.

## Risks

- **Shared per-IP `rateLimit` bucket in server tests**: Adding mutations before the `429` block could shift hit counts; mitigated by placing the `429` `describe` block at the very end of `server/tests/security.test.ts` and advancing `Date` past prior hits in `beforeEach` without relying on `afterEach` advances.
- **Static DB import binding to default SQLite file**: Existing `server/tests/tasks.test.ts` statically imports `../src/db` before `beforeAll` sets `process.env.DB_PATH`; mitigated by moving `{ db, migrateSchema }` to a dynamic `await import("../src/db")` inside `beforeAll` after `process.env.DB_PATH` is set.
- **Stale filter closure on post-delete refresh**: Toggling a filter while `DELETE` is in flight would re-fetch stale filters if calling the closed-over `loadTasks`; mitigated via `loadTasksRef`.
- **Accidental double-submit before React re-renders**: Rapid clicks on `"Yes, delete all"` could fire before `isDeletingCompleted` propagates; mitigated by both `TaskList`'s local in-flight ref guard and `App`'s `deletingListIdRef`.
- **CSS spacing regression on single-task delete**: Existing `.confirm-delete button { margin-left: 0.4rem; }` is used by `TaskRow.tsx`; mitigated by leaving it intact and resetting `margin-left: 0` specifically under `.done-confirm button`.
- **E2E flakiness from default list selection or collapsed `<details>`**: Newly seeded lists are not auto-selected on `page.goto("/")`, and rows inside collapsed `<details>` are hidden; mitigated by selecting seeded List 1 via the combobox and clicking `Done (N)` `<summary>` before asserting rows.

## Out of scope

- Deleting completed tasks across multiple or all lists at once.
- Undo, soft-delete (`deletedAt`), archive, or trash recovery views.
- Deleting open tasks or multi-select arbitrary task deletion.
- Adding multi-user authentication or CSRF session infrastructure.
- Changing `GET /api/lists/:listId/tasks` pagination (`limit = 50`) or adding list-level `completedCount` metadata to surface `Done` when 50+ newer/starred open tasks fill page 1 (users can use the `Done` filter chip).

## Open questions

- **Jira tracking keys / Control ID**: No Jira keys (`-`) or Control ID (`-`) are assigned yet. Confirm whether Feature and Story keys should be created and linked before opening/merging the PR (no technical blockers remain for implementation).
