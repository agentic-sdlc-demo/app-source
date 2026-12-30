# TAS-50: plan for agentic-sdlc-demo/app-source

| | |
|---|---|
| Design | design.md, beside this plan |
| Stories | TAS-51 (Bulk-delete backend API), TAS-52 (OpenAPI 3.1 contract), TAS-53 (Web API client & App state), TAS-54 (Done section UI & confirmation), TAS-55 (E2E & latency verification) |
| Repository | agentic-sdlc-demo/app-source (changes on agentic-sdlc/feature/F-20261230-delete-all-completed-tasks-in-activ-63ko) |
| Depends on | none |

## Summary

Implement confirmed permanent bulk deletion of all completed tasks (including starred completed tasks) within the active list in `agentic-sdlc-demo/app-source`. The plan adds a composite SQLite index (`idx_tasks_listId_status`), extends `audit()` with allowlisted metadata, adds `DELETE /api/lists/:listId/tasks/completed` (rate-limited, parameterized, no body or UUID runtime validator), documents the endpoint in OpenAPI 3.1, adds `deleteCompletedTasks(listId)` and list/filter-safe state management in `App.tsx`, renders an accessible sibling `"Delete all completed"` control with inline confirmation in `TaskList.tsx`, styles it without clashing with existing `.confirm-delete` spacing, and adds unit, API, query-plan, security, latency, and Playwright E2E tests.

## Changes

| File | Change | Story |
|---|---|---|
| `server/src/schema.sql` | Add idempotent composite index `CREATE INDEX IF NOT EXISTS idx_tasks_listId_status ON tasks(listId, status);`. | TAS-51 |
| `server/src/middleware/audit.ts` | Export `AuditMeta = { deletedCount?: number }` and extend `audit(action, entityId, meta?)`. | TAS-51 |
| `server/src/routes/tasks.ts` | Register `DELETE /lists/:listId/tasks/completed` with `rateLimit`, parameterized `requireList`, `DELETE FROM tasks WHERE listId = ? AND status = 'done'`, `audit("tasks.delete_completed", req.params.listId, { deletedCount })`, and HTTP `200` `{ deletedCount }`. | TAS-51 |
| `docs/openapi.yaml` | Add `/api/lists/{listId}/tasks/completed` (`delete`, `operationId: deleteCompletedTasksForList`) and `DeleteCompletedTasksResponse`. | TAS-52 |
| `web/src/api/client.ts` | Export `DeleteCompletedTasksResult` and `deleteCompletedTasks(listId)`. | TAS-53 |
| `web/src/App.tsx` | Add `activeListIdRef`, `deletingListId`/`deletingListIdRef`, `loadTasksSeqRef`, `loadTasksRef`, `handleDeleteCompleted`, and keyed `<TaskList>`. | TAS-53 |
| `web/src/components/TaskList.tsx` | Add sibling `.done-actions`, inline confirmation replacing trigger button, filter-aware copy, disabled states, and keyboard/focus management. | TAS-54 |
| `web/src/styles.css` | Add `.done-section`, `.done-actions`, `.done-confirm`, `:disabled`, and `:focus-visible` styles. | TAS-54 |
| `server/tests/tasks.test.ts` | Dynamic `../src/db` import after `DB_PATH`, API/audit/`EXPLAIN QUERY PLAN` tests, and 500-task latency test (`< 1000` ms) in isolated lists. | TAS-51, TAS-55 |
| `server/tests/security.test.ts` | SQLi-shaped `listId` `404`, security headers, and `429 rate_limited` block at end of file. | TAS-51 |
| `server/tests/docs.test.ts` | Verify `/api/lists/{listId}/tasks/completed` and `DeleteCompletedTasksResponse` in `GET /docs/openapi.yaml`. | TAS-52 |
| `web/tests/client.test.ts` | Unit tests for `deleteCompletedTasks(listId)` across `200`, `404`, `429`, `500`, and non-JSON `500`. | TAS-53 |
| `web/tests/TaskList.test.tsx` | Component tests for visibility, DOM placement, unfiltered/filtered copy, Cancel/Escape/Confirm, disabled states, and focus/keyboard behavior. | TAS-54 |
| `web/tests/App.test.tsx` | Add `deleteCompletedTasks: vi.fn()` mock and test success/toasts, duplicate prevention, filters, list switches, concurrency, and error recovery. | TAS-53, TAS-54 |
| `web/e2e/tasklist.spec.ts` | Playwright E2E multi-list confirmation, persistence across reload, and List 2 isolation test. | TAS-55 |
