# TAS-50: Delete All Completed Tasks in Active List

| | |
|---|---|
| Feature | TAS-50 (Epic: TAS-49) |
| Stories | TAS-51: Bulk-delete completed tasks backend API endpoint; TAS-52: OpenAPI 3.1 contract update for bulk-delete endpoint; TAS-53: Web API client and active-list bulk-delete state management; TAS-54: "Delete all completed" UI control and confirmation step in Done section; TAS-55: End-to-end and latency verification for bulk-deleting completed tasks |
| Target repositories | agentic-sdlc-demo/app-source |
| Knowledge tags | tasklist |
| Status | Draft |

## Context

Tasklist users currently have no bulk cleanup mechanism for finished work: clearing completed tasks requires expanding each row in [web/src/components/TaskRow.tsx](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/src/components/TaskRow.tsx#L52-L102), clicking `Delete`, and confirming one task at a time via `DELETE /api/tasks/:id` in [server/src/routes/tasks.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/routes/tasks.ts#L147-L173).

This specification defines the end-to-end design for permanently deleting all completed tasks (including starred completed tasks) within the active list only, with API response latency under 1,000 ms for up to 500 completed tasks alongside open tasks. It preserves single-task deletion, open tasks in the active list, and all tasks in other lists, while maintaining the repository's `security-baseline` posture (parameterized SQL, per-IP mutation rate limiting, restrictive HTTP headers, standard `AppError` envelopes without stack traces, and content-free structured audit logs).

## Goals

- Provide a single confirmed bulk-delete action (`DELETE /api/lists/:listId/tasks/completed`) that permanently deletes all `status = 'done'` rows—including starred completed tasks—scoped strictly to `listId`.
- Keep bulk-delete API latency under 1,000 ms for 500 completed tasks alongside open tasks using a composite SQLite index (`idx_tasks_listId_status`) and a single structured audit log entry per request.
- Prevent accidental deletion, invalid nested interactive HTML (`<button>` inside `<summary>`), stale list/filter overwrites, cross-list disabled-state bleed, and post-delete refresh crashes.
- Keep [docs/openapi.yaml](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/docs/openapi.yaml#L1-L60), Swagger UI delivery tested in [server/tests/docs.test.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/tests/docs.test.ts#L1-L51), and Redocly spec linting (`npm run lint:spec`) synchronized with the live API.
- Deliver automated unit, API, query-plan, security, rate-limit, latency, component, and Playwright E2E coverage.

## Non-goals

- Deleting completed tasks across multiple or all lists simultaneously.
- Soft-delete (`deletedAt`), undo, archive, or trash recovery views.
- Deleting open tasks or adding multi-select deletion of arbitrary tasks.
- Adding multi-user authentication, session cookies, or CSRF token infrastructure (documented as prerequisites before any future multi-user or network-exposed deployment).
- Adding full client-side pagination controls to `GET /api/lists/:listId/tasks` beyond documenting and handling the existing 50-item default page boundary.

## Design

### Components

All changes live in `agentic-sdlc-demo/app-source` and reuse existing server middleware, SQLite boot migration, typed fetch client, and React UI conventions:

| Layer | File | Change summary |
|---|---|---|
| Database schema | [server/src/schema.sql](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/schema.sql#L1-L24) | Add idempotent composite index `idx_tasks_listId_status ON tasks(listId, status)`, applied automatically on boot by [server/src/db.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/db.ts#L1-L45). |
| Audit middleware | [server/src/middleware/audit.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/middleware/audit.ts#L1-L5) | Extend `audit()` with a narrow, allowlisted `AuditMeta` (`{ deletedCount?: number }`) that cannot overwrite core fields (`ts`, `actor`, `action`, `entityId`) or accept task content. |
| Tasks router | [server/src/routes/tasks.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/routes/tasks.ts#L147-L173) | Register `DELETE /lists/:listId/tasks/completed` reusing `rateLimit`, `requireList`, parameterized `better-sqlite3` `db.prepare(...)`, `AppError`, and `audit()`. |
| OpenAPI contract | [docs/openapi.yaml](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/docs/openapi.yaml#L166-L225) | Add `/api/lists/{listId}/tasks/completed` (`delete`) and `DeleteCompletedTasksResponse` schema. |
| Web API client | [web/src/api/client.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/src/api/client.ts#L111-L125) | Export `DeleteCompletedTasksResult` and `deleteCompletedTasks(listId)` reusing `handle<T>` and `ApiError`. |
| App state | [web/src/App.tsx](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/src/App.tsx#L56-L195) | Add `activeListIdRef`, `deletingListId` (`string \| null`) + `deletingListIdRef`, `loadTasksSeqRef` stale-response guard, `handleDeleteCompleted`, graceful post-delete refresh error handling, and `<TaskList key={activeListId ?? "none"} ... />`. |
| Done section UI | [web/src/components/TaskList.tsx](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/src/components/TaskList.tsx#L1-L42) | Wrap `Done` `<details>` and a sibling `<div className="done-actions">` inside `<section className="done-section">`; implement inline confirmation replacing the trigger button (matching [web/src/components/TaskRow.tsx](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/src/components/TaskRow.tsx#L52-L102)), filter-aware copy, disabled states, and keyboard/focus management. |
| Stylesheet | [web/src/styles.css](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/src/styles.css#L276-L335) | Add `.done-section`, `.done-actions`, `.done-confirm`, focus-visible, and disabled button rules using existing CSS custom properties (`--danger`, `--accent`, `--fg`, `--muted`, `--border`). |

### Interfaces

#### 1. Backend HTTP endpoint

- **Route**: `DELETE /api/lists/:listId/tasks/completed` (mounted on `tasksRouter` under `/api` in [server/src/app.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/app.ts#L1-L46))
- **Middleware**: `rateLimit` from [server/src/middleware/rateLimit.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/middleware/rateLimit.ts#L1-L19) (60 mutating requests per 60,000 ms per IP). No request body is required.
- **Handler contract**:
  1. Call `requireList(req.params.listId)` — throws `new AppError(404, "not_found", "List not found")` ([server/src/middleware/errors.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/middleware/errors.ts#L1-L25)) if the list does not exist (no `DELETE` or `audit()` runs).
  2. Execute `db.prepare("DELETE FROM tasks WHERE listId = ? AND status = 'done'").run(req.params.listId)` and read `const deletedCount = result.changes`.
  3. Emit `audit("tasks.delete_completed", req.params.listId, { deletedCount })`.
  4. Respond HTTP `200` with `{ "deletedCount": <integer >= 0> }`.

#### 2. Audit helper (`server/src/middleware/audit.ts`)
- Extend `audit(action: string, entityId: string, meta?: AuditMeta)` with allowlisted `AuditMeta = { deletedCount?: number }` so core fields cannot be overwritten and no task titles or content are logged.

#### 3. OpenAPI 3.1 contract (`docs/openapi.yaml`)
- Add path `/api/lists/{listId}/tasks/completed` (`delete`, `operationId: deleteCompletedTasksForList`) and `DeleteCompletedTasksResponse` schema.

#### 4. Web API client (`web/src/api/client.ts`)
- Export `DeleteCompletedTasksResult` and `deleteCompletedTasks(listId)`.

#### 5. React component & styling (`web/src/components/TaskList.tsx`, `web/src/styles.css`)
- Sibling `<div className="done-actions">` alongside `<details>` inside `<section className="done-section">` with inline confirmation replacing the trigger button, filter-aware warning copy, disabled states, and keyboard/focus management.

### Data & Flows
- Composite index `idx_tasks_listId_status ON tasks(listId, status)` applied idempotently on boot.
- `App.tsx` tracks `deletingListId`, `activeListIdRef`, `loadTasksSeqRef`, and `loadTasksRef`, keys `<TaskList key={activeListId ?? "none"} />`, waits for HTTP `200`, re-fetches tasks, and reports exact server `deletedCount` in a status toast.

## Security and privacy
- Parameterized SQL only, per-IP mutation rate limiting (`60 req / 60s`), restrictive HTTP security headers, standard `AppError` envelopes without stack traces, and content-free structured audit logs.

## Test approach
- Server API, query-plan (`EXPLAIN QUERY PLAN`), 500-task latency (`< 1000` ms), security, and `429` rate-limit tests (`server/tests/tasks.test.ts`, `server/tests/security.test.ts`).
- OpenAPI lint (`npm run lint:spec`) and Swagger delivery tests (`server/tests/docs.test.ts`).
- Frontend client, `TaskList`, and `App` concurrency/error tests (`web/tests/client.test.ts`, `web/tests/TaskList.test.tsx`, `web/tests/App.test.tsx`).
- Playwright E2E multi-list isolation and persistence test (`web/e2e/tasklist.spec.ts`).

## Rollout and operations
- Build via `npm run build`, deploy to staging (`deploy/deploy.sh staging <tag>`), verify `/healthz`, `/docs/openapi.yaml`, and Playwright E2E against `http://localhost:8090`, promote to prod via `deploy/.release-approval` gate (`deploy/deploy.sh prod <tag>`). Rollback by redeploying the previous image tag.

## Story coverage

| Story | Sections |
|---|---|
| TAS-51: Bulk-delete completed tasks backend API endpoint | Design > Components, Design > Interfaces (1–2), Data & Flows, Security and privacy, Test approach, Rollout and operations |
| TAS-52: OpenAPI 3.1 contract update for bulk-delete endpoint | Design > Components, Design > Interfaces (3), Test approach, Rollout and operations |
| TAS-53: Web API client and active-list bulk-delete state management | Design > Components, Design > Interfaces (4), Data & Flows, Test approach |
| TAS-54: "Delete all completed" UI control and confirmation step in Done section | Design > Components, Design > Interfaces (5), Data & Flows, Test approach |
| TAS-55: End-to-end and latency verification for bulk-deleting completed tasks | Data & Flows, Test approach, Rollout and operations |
