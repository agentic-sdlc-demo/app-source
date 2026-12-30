# -: Delete All Completed Tasks in Active List

| | |
|---|---|
| Feature | - (Jira key unassigned) |
| Stories | Story 1: Bulk-delete completed tasks backend API endpoint; Story 2: OpenAPI 3.1 contract update for bulk-delete endpoint; Story 3: Web API client and active-list bulk-delete state management; Story 4: "Delete all completed" UI control and confirmation step in Done section; Story 5: End-to-end and latency verification for bulk-deleting completed tasks |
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
- **Middleware**: `rateLimit` from [server/src/middleware/rateLimit.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/middleware/rateLimit.ts#L1-L19) (60 mutating requests per 60,000 ms per IP). No request body is accepted or required.
- **Handler contract**:
  1. Call `requireList(req.params.listId)` — throws `new AppError(404, "not_found", "List not found")` ([server/src/middleware/errors.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/middleware/errors.ts#L1-L25)) if the list does not exist (no `DELETE` or `audit()` runs).
  2. Execute `db.prepare("DELETE FROM tasks WHERE listId = ? AND status = 'done'").run(req.params.listId)` and read `const deletedCount = result.changes`.
  3. Emit `audit("tasks.delete_completed", req.params.listId, { deletedCount })`.
  4. Respond HTTP `200` with `{ "deletedCount": <integer >= 0> }`.
- **Responses**:

| Status | Body | Condition |
|---|---|---|
| `200 OK` | `{ "deletedCount": 3 }` (or `0`) | List exists; all `status = 'done'` rows in `listId` deleted (including starred). |
| `404 Not Found` | `{ "error": { "code": "not_found", "message": "List not found" } }` | `listId` does not exist in `lists`. |
| `429 Too Many Requests` | `{ "error": { "code": "rate_limited", "message": "Too many requests — try again shortly" } }` | Caller exceeded per-IP mutation rate limit. |
| `500 Internal Server Error` | `{ "error": { "code": "internal_error", "message": "Something went wrong" } }` | Unexpected database or runtime error via `errorHandler`. |

#### 2. Audit helper (`server/src/middleware/audit.ts`)

Refines the feature draft's `Record<string, unknown>` metadata parameter to a strict allowlisted type so callers can never overwrite core audit fields (`ts`, `actor`, `action`, `entityId`) or leak task titles/content at compile time or runtime:

```ts
export interface AuditMeta {
  deletedCount?: number;
}

export function audit(action: string, entityId: string, meta?: AuditMeta): void {
  const entry: {
    ts: string;
    actor: string;
    action: string;
    entityId: string;
    deletedCount?: number;
  } = {
    ts: new Date().toISOString(),
    actor: "local-user",
    action,
    entityId,
  };
  if (meta?.deletedCount !== undefined) {
    entry.deletedCount = meta.deletedCount;
  }
  console.log(JSON.stringify(entry));
}
```

- Existing 2-argument callers (`audit("task.delete", id)`, etc.) continue emitting `{ ts, actor: "local-user", action, entityId }` with no `deletedCount` property.
- Bulk-delete emits `{ ts, actor: "local-user", action: "tasks.delete_completed", entityId: <listId>, deletedCount: <number> }`.

#### 3. OpenAPI 3.1 contract (`docs/openapi.yaml`)

Add path `/api/lists/{listId}/tasks/completed` directly after `/api/lists/{listId}/tasks` in [docs/openapi.yaml](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/docs/openapi.yaml#L166-L225):

- `delete`:
  - `tags: [tasks]`
  - `summary: Delete all completed tasks in a list`
  - `description: Permanently delete all completed tasks (including starred completed tasks) belonging to a specific list.`
  - `operationId: deleteCompletedTasksForList`
  - `parameters`: `listId` (`in: path`, `required: true`, `schema: { type: string, format: uuid }`)
  - `responses`:
    - `'200'`: `$ref: '#/components/schemas/DeleteCompletedTasksResponse'`
    - `'404'`: `$ref: '#/components/schemas/ErrorResponse'`
    - `'429'`: `$ref: '#/components/schemas/ErrorResponse'`
    - `'500'`: `$ref: '#/components/schemas/ErrorResponse'`
- Add component schema `DeleteCompletedTasksResponse`:
  ```yaml
  DeleteCompletedTasksResponse:
    type: object
    description: Result of bulk-deleting completed tasks in a list
    required:
      - deletedCount
    additionalProperties: false
    properties:
      deletedCount:
        type: integer
        minimum: 0
        description: Number of completed tasks permanently deleted
  ```

#### 4. Web API client (`web/src/api/client.ts`)

Add to [web/src/api/client.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/src/api/client.ts#L111-L125):

```ts
export interface DeleteCompletedTasksResult {
  deletedCount: number;
}

export async function deleteCompletedTasks(listId: string): Promise<DeleteCompletedTasksResult> {
  const res = await fetch(`/api/lists/${listId}/tasks/completed`, { method: "DELETE" });
  return handle<DeleteCompletedTasksResult>(res);
}
```

- Resolves with `{ deletedCount: number }` on HTTP `200`.
- Reuses `handle<T>` ([web/src/api/client.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/src/api/client.ts#L1-L60)) to throw `ApiError(code, message)` on `404`, `429`, `500`, or non-JSON error bodies.
- `listTasks(listId, filters)` retains its exact 2-parameter signature so existing unit tests in [web/tests/App.test.tsx](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/tests/App.test.tsx#L1-L60) (`expect(client.listTasks).toHaveBeenCalledWith("l2", expect.any(Object))`) remain unchanged.

#### 5. React component props and DOM structure (`web/src/components/TaskList.tsx`)

Extend `Props` with optional fields so all 5 existing renders in [web/tests/TaskList.test.tsx](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/tests/TaskList.test.tsx#L1-L53) continue to compile and pass unchanged:

```ts
interface Props {
  tasks: Task[];
  onToggle: (task: Task) => void;
  onUpdate: (id: string, patch: Partial<Pick<Task, "title" | "priority" | "dueDate" | "starred">>) => void;
  onDelete: (id: string) => void;
  onDeleteCompleted?: () => Promise<void> | void;
  isDeletingCompleted?: boolean;
  isFiltered?: boolean;
}
```

**DOM structure when `done.length > 0`**:

```tsx
<section className="done-section">
  <details>
    <summary>Done ({done.length})</summary>
    <ul>
      {done.map((t) => (
        <TaskRow key={t.id} task={t} onToggle={onToggle} onUpdate={onUpdate} onDelete={onDelete} />
      ))}
    </ul>
  </details>
  {onDeleteCompleted && (
    <div className="done-actions" onKeyDown={handleActionsKeyDown}>
      {confirmingDelete ? (
        <div
          className="confirm-delete done-confirm"
          role="group"
          aria-label="Confirm delete all completed tasks"
        >
          <p className="done-confirm-message">{confirmationCopy}</p>
          <div className="done-confirm-buttons">
            <button
              type="button"
              className="delete-btn"
              disabled={Boolean(isDeletingCompleted)}
              onClick={handleConfirmDelete}
            >
              Yes, delete all
            </button>
            <button
              ref={cancelBtnRef}
              type="button"
              disabled={Boolean(isDeletingCompleted)}
              onClick={handleCancelDelete}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button
          ref={triggerBtnRef}
          type="button"
          className="delete-btn"
          disabled={Boolean(isDeletingCompleted)}
          onClick={() => setConfirmingDelete(true)}
        >
          Delete all completed
        </button>
      )}
    </div>
  )}
</section>
```

**Explicit UI/UX decisions**:
- **Trigger replacement during confirmation**: Matching [web/src/components/TaskRow.tsx](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/src/components/TaskRow.tsx#L52-L102), clicking `"Delete all completed"` **replaces** the trigger button with the inline confirmation block (`.confirm-delete.done-confirm`). When `isDeletingCompleted` is `true`, whichever controls are mounted are disabled (`"Yes, delete all"` and `"Cancel"` while confirming, or `"Delete all completed"` if the user switched away and switched back to the same list while its request is still in flight).
- **Confirmation copy**:
  - When `!isFiltered`: `"Permanently delete all completed tasks in this list (including starred completed tasks)? This cannot be undone."`
  - When `isFiltered`: `"Permanently delete ALL completed tasks in this list (including starred completed tasks and completed tasks hidden by active filters)? This cannot be undone."`
- **Focus and keyboard contract**:
  - Opening confirmation (`confirmingDelete`: `false -> true`) moves focus to `"Cancel"` (`cancelBtnRef.current?.focus()`).
  - Clicking `"Cancel"` or pressing `Escape` (when `!isDeletingCompleted`) closes confirmation and restores focus to `"Delete all completed"` (`triggerBtnRef.current?.focus()` via a ref flag so initial mount never steals focus).
  - Because `<div className="done-actions">` is a sibling of `<details>` (never inside `<summary>`), `Tab`/`Shift+Tab`, `Enter`, `Space`, and clicks never toggle `<details>`.
  - `screen.getByText(/^Done/).closest("details")` in [web/tests/TaskList.test.tsx](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/tests/TaskList.test.tsx#L1-L53) remains intact.

#### 6. Styling (`web/src/styles.css`)

Append rules to [web/src/styles.css](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/src/styles.css#L276-L335) reusing existing CSS variables (`--danger`, `--accent`, `--fg`, `--muted`, `--border`) and disabled/focus patterns from [web/src/styles.css](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/src/styles.css#L166-L225):

```css
.done-section {
  margin-top: 1.5rem;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.done-section summary {
  cursor: pointer;
  font-weight: 600;
  color: var(--muted);
}
.done-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.done-confirm {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
  padding: 0.5rem 0.75rem;
  border: 1px solid var(--danger);
  border-radius: 6px;
  font-size: 0.85rem;
}
.done-confirm-message {
  margin: 0;
  color: var(--fg);
}
.done-confirm-buttons {
  display: flex;
  gap: 0.4rem;
}
.delete-btn:disabled,
.done-confirm button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.delete-btn:focus-visible,
.done-confirm button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
```

### Data

#### Schema and index verification (`idx_tasks_listId_status` vs. `idx_tasks_listId`)

[server/src/schema.sql](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/schema.sql#L1-L24) currently defines two single-column indexes on `tasks`:
- `idx_tasks_listId ON tasks(listId)`
- `idx_tasks_status ON tasks(status)`

**Evaluation of whether `idx_tasks_listId_status` is needed**:
- With only `idx_tasks_listId`, SQLite executes `DELETE FROM tasks WHERE listId = ? AND status = 'done'` by scanning **every task in the list** (both `open` and `done`) via `idx_tasks_listId` and fetching each table row to filter `status = 'done'`. In a list with many open tasks, this performs unnecessary table lookups.
- Adding `CREATE INDEX IF NOT EXISTS idx_tasks_listId_status ON tasks(listId, status);` allows SQLite to perform a direct two-column B-tree seek (`SEARCH tasks USING INDEX idx_tasks_listId_status (listId=? AND status=?)`), touching only `status = 'done'` rows in the target list. It also accelerates existing filtered queries in [server/src/routes/tasks.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/routes/tasks.ts#L1-L60) (`GET /api/lists/:listId/tasks?status=open|done` and its `SELECT COUNT(*)` query, which becomes a covering index scan).
- Existing `idx_tasks_listId` is kept untouched to preserve backwards compatibility during rollout and rollback.
- **Assumption**: SQLite's query planner selects `idx_tasks_listId_status` over `idx_tasks_listId` for `DELETE FROM tasks WHERE listId = ? AND status = 'done'` because it matches two equality predicates instead of one. **How to check**: automated `EXPLAIN QUERY PLAN` assertion in [server/tests/tasks.test.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/tests/tasks.test.ts#L1-L47) verifying `detail` contains `idx_tasks_listId_status`.

#### Pagination (`limit = 50`) interaction with `Done` visibility

`GET /api/lists/:listId/tasks` in [server/src/routes/tasks.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/routes/tasks.ts#L103-L151) defaults to `limit = 50, offset = 0` and orders unfiltered results by `starred DESC, createdAt DESC` (not grouped by `status`). [web/src/App.tsx](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/src/App.tsx#L56-L115) fetches only page 1:

1. **Completed tasks pushed beyond row 50**: If a list has 50+ starred/newer open tasks on page 1, `done.length === 0` in the loaded slice, so `Done` and `"Delete all completed"` are not rendered on the unfiltered view. Users can still reach them by selecting the `Done` status chip (`filters.status === "done"`), which queries `status=done` directly and displays up to 50 completed tasks alongside `"Delete all completed"`.
2. **Count shown in `Done (N)` vs. server `deletedCount`**: `Done (N)` reflects completed tasks present in the current 50-item filtered slice, whereas `DELETE /api/lists/:listId/tasks/completed` deletes **all** completed tasks in the active list on the server. Returning `{ deletedCount }` lets the status toast report the true server total deleted, and re-fetching `loadTasks()` after HTTP `200` immediately pulls in open tasks previously hidden beyond row 50.
3. **Open status filter**: When `filters.status === "open"`, `done.length === 0`, so `Done` and `"Delete all completed"` remain hidden until the user clears the `Open` filter.

### Flows

#### 1. List-scoped pending state and confirmation reset (`web/src/App.tsx`)

- Track `const [deletingListId, setDeletingListId] = useState<string | null>(null);` and a synchronous mirror `const deletingListIdRef = useRef<string | null>(null);`.
- Track `const activeListIdRef = useRef<string | null>(activeListId);` kept synchronized on render and immediately inside `handleSelectList(id)` (`activeListIdRef.current = id`).
- Derive:
  - `const isDeletingCompleted = activeListId !== null && deletingListId === activeListId;`
  - `const isFiltered = Boolean(filters.priority || filters.overdue || filters.dueToday);`
- Render `<TaskList key={activeListId ?? "none"} tasks={tasks} onToggle={handleToggle} onUpdate={handleUpdate} onDelete={handleDelete} onDeleteCompleted={handleDeleteCompleted} isDeletingCompleted={isDeletingCompleted} isFiltered={isFiltered} />`.
  - Switching from List A to List B changes `key`, unmounting List A's `TaskList` and immediately resetting any open inline confirmation.
  - Because `deletingListId` holds `"listA"` while `activeListId` is `"listB"`, `isDeletingCompleted` evaluates to `false` on List B—List B is never disabled by List A's in-flight request.
  - Switching back to List A while its request is still in flight evaluates `isDeletingCompleted` to `true`, keeping List A's `"Delete all completed"` button disabled until the request settles.

#### 2. Stale-response guard on `loadTasks()` (`web/src/App.tsx`)

Add `const loadTasksSeqRef = useRef(0);` and update `loadTasks` to return `Promise<"ok" | "stale" | "error">`:

```ts
const loadTasks = useCallback(
  async (options?: { suppressFullPageError?: boolean }): Promise<"ok" | "stale" | "error"> => {
    const targetListId = activeListId;
    if (!targetListId) return "stale";
    const seq = ++loadTasksSeqRef.current;
    try {
      const today = new Date().toISOString().slice(0, 10);
      let items = await listTasks(targetListId, {
        status: filters.status,
        priority: filters.priority,
        dueBefore: filters.overdue ? today : undefined,
      });
      if (seq !== loadTasksSeqRef.current || activeListIdRef.current !== targetListId) {
        return "stale";
      }
      if (filters.dueToday) {
        items = items.filter((t) => t.dueDate === today);
      }
      setTasks(items);
      return "ok";
    } catch (err) {
      if (seq !== loadTasksSeqRef.current || activeListIdRef.current !== targetListId) {
        return "stale";
      }
      if (!options?.suppressFullPageError) {
        setErrorMessage(err instanceof ApiError ? err.message : "network error");
        setLoadState("error");
      }
      return "error";
    }
  },
  [activeListId, filters],
);
```

- Any out-of-order response from a previous list selection or filter toggle has `seq !== loadTasksSeqRef.current` (or mismatched `activeListIdRef.current`) and is silently discarded without overwriting `tasks` or triggering `<ErrorState />`.

#### 3. Bulk-delete execution and error recovery (`handleDeleteCompleted`)

```text
User clicks "Delete all completed" -> inline confirmation replaces trigger (focus on "Cancel")
User clicks "Yes, delete all"
  -> App.handleDeleteCompleted()
     1. targetListId = activeListIdRef.current
     2. If !targetListId or deletingListIdRef.current === targetListId -> return (no duplicate request)
     3. Set deletingListIdRef.current = targetListId; setDeletingListId(targetListId)
     4. await deleteCompletedTasks(targetListId)   [no optimistic removal before HTTP 200]
     5. If activeListIdRef.current !== targetListId -> return (user switched lists; do not mutate new list)
     6. result = await loadTasks({ suppressFullPageError: true })
     7. If activeListIdRef.current !== targetListId -> return
     8. baseMsg = deletedCount === 0 ? "No completed tasks to delete"
                : deletedCount === 1 ? "Deleted 1 completed task"
                : `Deleted ${deletedCount} completed tasks`
     9. If result === "error":
          setTasks((prev) => prev.filter((t) => t.status !== "done"))  // already deleted on server
          showToast(`${baseMsg}, but couldn't refresh the list`)
        Else ("ok" or "stale"):
          showToast(baseMsg)
  -> On DELETE rejection (catch err):
     1. If activeListIdRef.current !== targetListId -> return
     2. If err instanceof ApiError && err.code === "not_found":
          await loadLists()
          showToast(err.message)  // "List not found"
        Else:
          showToast(err instanceof ApiError ? err.message : "Couldn't delete completed tasks")
          // existing tasks state stays intact; no stale-closure rollback
  -> Finally:
     1. If deletingListIdRef.current === targetListId -> deletingListIdRef.current = null
     2. setDeletingListId((curr) => (curr === targetListId ? null : curr))
```

## Alternatives considered

- **Soft-delete (`deletedAt`) / undo toast**: Rejected. Adds schema migrations across every task read/count query and trash/purge semantics explicitly outside scope.
- **`DELETE /api/lists/:listId/tasks?status=done`**: Rejected. A missing or mistyped query parameter could delete all tasks in a list; the dedicated `/completed` subpath makes intent explicit in routing, OpenAPI, and audit semantics.
- **HTTP `204 No Content` response**: Rejected. Because filters or the 50-item default page limit can hide completed tasks on screen, returning HTTP `200 { deletedCount }` is required for accurate user feedback in the toast.
- **Per-task audit log lines**: Rejected. Writing 500+ synchronous JSON log lines per request degrades latency and floods logs; one structured entry (`action: "tasks.delete_completed"`, `entityId: listId`, `deletedCount`) satisfies `security-baseline` without task content.
- **Optimistic removal with `prevTasks` rollback** (pattern in `handleDelete` at [web/src/App.tsx](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/src/App.tsx#L161-L195)): Rejected. Captures stale `tasks` across list switches or concurrent open-task edits and fails to surface open tasks past the 50-item page boundary. Waiting for HTTP `200` + guarded `loadTasks()` avoids both bugs, and local pruning runs only as a fallback when `DELETE` already succeeded (`200`) but the follow-up `GET` failed.
- **Passing `AbortSignal` as a 3rd parameter to `listTasks()`**: Rejected. Existing assertions in [web/tests/App.test.tsx](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/tests/App.test.tsx#L1-L60) assert exact 2-argument calls (`toHaveBeenCalledWith("l2", expect.any(Object))`); a monotonic `loadTasksSeqRef` sequence counter prevents stale responses cleanly without changing `listTasks`'s call signature.
- **Nesting `<button>` inside `<summary>` or inside collapsed `<details>` body**: Rejected. Nesting interactive elements inside `<summary>` violates HTML/ARIA accessibility; putting the button inside the `<details>` body hides it while `Done` is collapsed. A sibling `<div className="done-actions">` inside `<section className="done-section">` keeps valid HTML and persistent visibility.
- **Exporting a `resetRateLimit()` test helper from `rateLimit.ts`**: Rejected. Avoids adding test-only state mutation backdoors to production security middleware; faking `Date` via `vi.useFakeTimers({ toFake: ["Date"] })` and ordering the `429` test last cleanly isolates the shared per-IP `hits` map.

## Security and privacy

- **Authentication and CSRF posture**: Tasklist is currently a single-local-user application with no authentication or session cookies. `DELETE` is a non-simple HTTP method (triggers CORS preflight), and [server/src/app.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/app.ts#L1-L46) sends no CORS headers while enforcing `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Content-Security-Policy: default-src 'self'`. **Assumption**: Deployment remains single-local-user without cookie auth. **How to check**: Confirm `server/src/app.ts` adds no `Access-Control-Allow-Origin` or cookie auth; if multi-user auth or network exposure is added later, route authentication and CSRF/`Origin` validation are mandatory prerequisites before enabling irreversible bulk deletion.
- **SQL injection prevention**: Both `SELECT id FROM lists WHERE id = ?` and `DELETE FROM tasks WHERE listId = ? AND status = 'done'` use parameterized `better-sqlite3` statements.
- **Rate limiting**: Wired through [server/src/middleware/rateLimit.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/middleware/rateLimit.ts#L1-L19) (`60` mutating requests per `60,000 ms` per IP), returning `429 rate_limited`.
- **Error hygiene**: Missing lists throw `AppError(404, "not_found", "List not found")` handled by `errorHandler` in [server/src/middleware/errors.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/middleware/errors.ts#L1-L25) with zero stack traces, SQL errors, or filesystem paths.
- **Audit log privacy & integrity**: `audit("tasks.delete_completed", req.params.listId, { deletedCount })` restricts metadata to `AuditMeta = { deletedCount?: number }`, never logs task titles or content, and constructs core fields (`ts`, `actor`, `action`, `entityId`) explicitly so metadata cannot overwrite them.

## Test approach

Every layer has concrete, deterministic automated checks executed via `npm run lint:spec`, `npm test` (workspaces `server` and `web`), and Playwright E2E:

| Suite | File | Concrete cases |
|---|---|---|
| Server API, query plan & latency | [server/tests/tasks.test.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/tests/tasks.test.ts#L1-L47) | 1. Deletes unstarred and starred `done` tasks in target list, returns `200 { deletedCount }`, preserves open tasks in target list and all tasks (open + done) in another list.<br>2. Returns `200 { deletedCount: 0 }` when target list has zero completed tasks; open tasks untouched.<br>3. Returns `404 { error: { code: "not_found", message: "List not found" } }` for unknown `listId` and emits no audit log.<br>4. Emits exactly one structured audit log (`action: "tasks.delete_completed"`, `entityId: listId`, `deletedCount`, no task titles) and preserves 2-arg audit callers.<br>5. `EXPLAIN QUERY PLAN DELETE FROM tasks WHERE listId = ? AND status = 'done'` asserts `idx_tasks_listId_status` is used.<br>6. Existing single-task `DELETE /api/tasks/:id` still returns `204`.<br>7. **Latency**: seed 500 completed tasks + open tasks directly via SQLite `db` inside a transaction (avoiding HTTP rate-limit exhaustion), call `DELETE /api/lists/:listId/tasks/completed`, assert `200 { deletedCount: 500 }`, open tasks intact, and `performance.now()` elapsed `< 1000` ms. |
| Server security & rate limit | [server/tests/security.test.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/tests/security.test.ts#L1-L46) | 1. SQL-injection-shaped `listId` (`"'; DROP TABLE tasks; --"`) returns standard `404` without stack traces or table damage.<br>2. Restrictive security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Content-Security-Policy: default-src 'self'`) present on bulk-delete response.<br>3. **Rate-limit isolation**: place the `429` test in a dedicated `describe` block **at the end of the file**, enable `vi.useFakeTimers({ toFake: ["Date"] })` (faking only `Date` so Supertest sockets/timers stay real), advance `vi.advanceTimersByTime(61_000)` in `beforeEach` and `afterEach` (restoring `vi.useRealTimers()` in `finally`), send 60 requests then assert the 61st returns `429` with `error.code === "rate_limited"`. |
| OpenAPI spec & docs delivery | [server/tests/docs.test.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/tests/docs.test.ts#L1-L51) + `npm run lint:spec` | 1. `npm run lint:spec` passes with 0 errors and 0 warnings.<br>2. `GET /docs/openapi.yaml` asserts `paths["/api/lists/{listId}/tasks/completed"].delete` exists, `200` references `DeleteCompletedTasksResponse`, `components.schemas.DeleteCompletedTasksResponse.properties.deletedCount` has `type: "integer"` and `minimum: 0`, and served YAML matches disk verbatim. |
| Web API client unit | `web/tests/client.test.ts` (new) | Mock `global.fetch` for `deleteCompletedTasks(listId)`: verifies `DELETE /api/lists/${listId}/tasks/completed`, resolves `{ deletedCount }` on `200`, throws `ApiError` with exact `code` and `message` on `404`, `429`, and `500`, and falls back to `"unknown_error"` on non-JSON `500`. |
| `TaskList` component unit | [web/tests/TaskList.test.tsx](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/tests/TaskList.test.tsx#L1-L53) | 1. All 5 existing tests pass unchanged.<br>2. Button hidden when `done.length === 0` or `onDeleteCompleted` omitted; visible outside `<summary>` when `done.length > 0` whether `<details>` is collapsed or expanded.<br>3. Clicking `"Delete all completed"` replaces the button with confirmation copy (unfiltered vs. `isFiltered={true}`), moves focus to `"Cancel"`, does not call `onDeleteCompleted`, and preserves `<details>` open/closed state.<br>4. `"Cancel"` and `Escape` close confirmation and restore focus to `"Delete all completed"`.<br>5. `"Yes, delete all"` calls `onDeleteCompleted` once and resets confirmation on settle.<br>6. `isDeletingCompleted={true}` disables mounted delete/confirm/cancel buttons and ignores `Escape`.<br>7. Keyboard navigation (`Tab`, `Enter`, `Space`) operates buttons without toggling `<details>`. |
| `App` state & concurrency | [web/tests/App.test.tsx](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/tests/App.test.tsx#L56-L110) | 1. Success flow: calls `deleteCompletedTasks(activeListId)`, re-fetches `listTasks`, displays singular/plural/zero toast (`Deleted 1 completed task`, `Deleted 3 completed tasks`, `No completed tasks to delete`).<br>2. Duplicate clicks while pending trigger only one `deleteCompletedTasks` call.<br>3. Switching lists mid-confirmation resets inline confirmation (`key={activeListId ?? "none"}`).<br>4. Switching to List B while List A's delete is in flight keeps List B's `"Delete all completed"` enabled and prevents List A's resolution or rejection from mutating/re-fetching List B.<br>5. Out-of-order `listTasks()` responses from prior list/filter are ignored (`loadTasksSeqRef`).<br>6. Post-delete `loadTasks()` failure after `200` does not show `<ErrorState />`; prunes done tasks locally and shows `"...but couldn't refresh the list"` toast.<br>7. `404 not_found` refreshes `getLists()` and shows `"List not found"`; `429`/`500` shows `err.message`; non-`ApiError` shows `"Couldn't delete completed tasks"` without clobbering `tasks`. |
| Playwright E2E | [web/e2e/tasklist.spec.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/e2e/tasklist.spec.ts#L1-L48) | Run against staging (`http://localhost:8090` via [web/playwright.config.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/playwright.config.ts#L1-L9) and [deploy/docker-compose.yml](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/deploy/docker-compose.yml#L1-L28)):<br>1. Seed two lists via `request` API, each with open + completed tasks (including a starred completed task in List 1).<br>2. Click `"Delete all completed"` (while `<details>` is collapsed) -> `"Cancel"`; **expand `<details>` by clicking the `Done (N)` `<summary>`** before asserting individual completed and starred-completed rows remain visible.<br>3. Click `"Delete all completed"` -> `"Yes, delete all"`; assert `Done` section disappears, status toast reports exact count, open tasks remain visible.<br>4. Reload page; assert completed tasks (including starred) remain permanently deleted.<br>5. Switch to List 2; **expand `<details>` by clicking `Done (N)` `<summary>`** before asserting List 2's completed and open tasks remain visible. |

## Rollout and operations

- **Build & packaging**: `npm run build` builds `web/dist` and `server/dist` (copying `server/src/schema.sql` to `server/dist/schema.sql` and `docs/openapi.yaml` to `server/dist/openapi.yaml`).
- **Database index rollout**: `CREATE INDEX IF NOT EXISTS idx_tasks_listId_status ON tasks(listId, status);` runs automatically and idempotently on boot via `db.exec(schema)` in [server/src/db.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/db.ts#L1-L45). Zero downtime or manual migration required.
- **Staged deploy** (per [deploy/deploy.sh](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/deploy/deploy.sh#L1-L28) and [deploy/docker-compose.yml](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/deploy/docker-compose.yml#L1-L28)):
  1. Verify CI passes (`npm run lint:spec` and `npm test`).
  2. Build image `tasklist:<tag>` and run `deploy/deploy.sh staging <tag>` (starts `tasklist-staging` on port `8090`).
  3. Verify `GET http://localhost:8090/healthz`, `GET http://localhost:8090/docs/openapi.yaml`, and execute `BASE_URL=http://localhost:8090 npm run test:e2e --workspace=web` (prerequisite: `npx playwright install`).
  4. Release manager writes `echo '<tag>' > deploy/.release-approval` (single-use gate in [deploy/deploy.sh](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/deploy/deploy.sh#L1-L28)) and runs `deploy/deploy.sh prod <tag>` (`tasklist-prod` on port `8091`).
- **Observability**: Latency and 5xx counters are automatically recorded by the `recordRequest` middleware in [server/src/app.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/app.ts#L1-L46) and exposed at `/metrics`; bulk-delete mutations emit structured JSON audit lines (`action: "tasks.delete_completed"`) to stdout.
- **Rollback**: Redeploy previous image tag via `deploy/deploy.sh <staging|prod> <previous-tag>` (with fresh `.release-approval` for prod). `idx_tasks_listId_status` is backwards-compatible with older builds and safe to retain (or remove via `DROP INDEX IF EXISTS idx_tasks_listId_status;`). Permanently deleted rows cannot be recovered without a SQLite backup.

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Accidental deletion of starred or filter-hidden completed tasks | Irreversible data loss | Inline confirmation replaces trigger button, defaults focus to `"Cancel"`, explicitly warns about starred completed tasks, and escalates warning copy when `isFiltered` is `true`. |
| Shared `rateLimit.ts` `hits` map causes cascading `429` test failures | Flaky CI in `server/tests/security.test.ts` | Place `429` test last and isolate its time window with `vi.useFakeTimers({ toFake: ["Date"] })` + `vi.advanceTimersByTime(61_000)`. |
| 50-item default page limit hides `Done` when 50+ open tasks exist on page 1 | User cannot see `"Delete all completed"` on unfiltered view | Document workaround (`Done` filter chip surfaces completed tasks and button), report authoritative server `deletedCount` in toast, and re-fetch `loadTasks()` on `200` to surface paginated open tasks. |
| Stale `loadTasks()` response or mid-flight list switch corrupts active list UI | Wrong tasks shown or List B wrongly disabled | Track `deletingListId: string \| null`, key `<TaskList key={activeListId ?? "none"} />`, guard `loadTasks()` with `loadTasksSeqRef`, and guard all post-await state mutations with `activeListIdRef`. |
| Post-delete `loadTasks()` fails after `DELETE` returned `200` | Unnecessary full-page `<ErrorState />` after successful delete | Call `loadTasks({ suppressFullPageError: true })`; on `"error"`, prune `done` tasks locally and display a partial-success toast. |
| Playwright assertions fail on rows inside collapsed `<details>` | E2E test flakiness/failure | Explicitly click `Done (N)` `<summary>` to expand `<details>` before asserting visibility of individual completed task rows. |

## Open questions

- **Jira tracking keys**: No Jira keys are assigned yet (`Jira keys: -`). Confirm and link the Feature and Story keys in the header table and Story coverage once created in project `TAS`.
- **Follow-up on `Done` visibility beyond 50 open tasks (non-blocking)**: Because `GET /api/lists/:listId/tasks` returns at most 50 mixed-status tasks on page 1, a list with >= 50 newer/starred open tasks hides `Done` on the unfiltered view (users can still filter by `Done`). Confirm whether a future story should add a `completedCount` field to list metadata or separate open/done queries; out of scope for this change.

## Story coverage

| Story | Sections |
|---|---|
| Story 1: Bulk-delete completed tasks backend API endpoint | Design > Components, Design > Interfaces (1–2), Design > Data, Security and privacy, Test approach, Rollout and operations |
| Story 2: OpenAPI 3.1 contract update for bulk-delete endpoint | Design > Components, Design > Interfaces (3), Test approach, Rollout and operations |
| Story 3: Web API client and active-list bulk-delete state management | Design > Components, Design > Interfaces (4), Design > Data, Design > Flows (1–3), Alternatives considered, Test approach, Risks |
| Story 4: "Delete all completed" UI control and confirmation step in Done section | Design > Components, Design > Interfaces (5–6), Design > Flows (1), Alternatives considered, Test approach, Risks |
| Story 5: End-to-end and latency verification for bulk-deleting completed tasks | Design > Data, Test approach, Rollout and operations, Risks |

## Sources

- [CLAUDE.md](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/CLAUDE.md#L14-L20)
- [README.md](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/README.md#L13-L20)
- [deploy/deploy.sh](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/deploy/deploy.sh#L1-L28)
- [deploy/docker-compose.yml](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/deploy/docker-compose.yml#L1-L28)
- [docs/openapi.yaml](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/docs/openapi.yaml#L1-L60)
- [server/src/app.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/app.ts#L1-L46)
- [server/src/db.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/db.ts#L1-L45)
- [server/src/schema.sql](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/schema.sql#L1-L24)
- [server/src/routes/tasks.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/routes/tasks.ts#L1-L60)
- [server/src/middleware/audit.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/middleware/audit.ts#L1-L5)
- [server/src/middleware/errors.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/middleware/errors.ts#L1-L25)
- [server/src/middleware/rateLimit.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/src/middleware/rateLimit.ts#L1-L19)
- [server/tests/tasks.test.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/tests/tasks.test.ts#L1-L47)
- [server/tests/security.test.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/tests/security.test.ts#L1-L46)
- [server/tests/docs.test.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/server/tests/docs.test.ts#L1-L51)
- [web/playwright.config.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/playwright.config.ts#L1-L9)
- [web/src/api/client.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/src/api/client.ts#L1-L60)
- [web/src/App.tsx](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/src/App.tsx#L56-L115)
- [web/src/components/TaskList.tsx](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/src/components/TaskList.tsx#L1-L42)
- [web/src/components/TaskRow.tsx](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/src/components/TaskRow.tsx#L52-L102)
- [web/src/styles.css](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/src/styles.css#L276-L335)
- [web/tests/App.test.tsx](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/tests/App.test.tsx#L1-L60)
- [web/tests/TaskList.test.tsx](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/tests/TaskList.test.tsx#L1-L53)
- [web/e2e/tasklist.spec.ts](https://github.com/agentic-sdlc-demo/app-source/blob/868a12ce053c0eca7dec9a1bd0d8a3b6a6eaceb9/web/e2e/tasklist.spec.ts#L1-L48)
