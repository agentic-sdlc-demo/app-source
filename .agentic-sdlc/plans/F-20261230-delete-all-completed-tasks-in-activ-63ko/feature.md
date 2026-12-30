# Feature: TAS-50 — Delete All Completed Tasks in Active List

Completed tasks accumulate in a list's `Done` section over time, and Tasklist users currently have to expand each row, click Delete, and confirm one task at a time to clear them. Derived from the *Delete All Completed Tasks in Active List* requirements brief, this feature adds a confirmed "Delete all completed" action scoped to the active list only, permanently deleting all completed tasks (including starred completed tasks) with API response latency under 1,000 ms for up to 500 completed tasks, while preserving open tasks and all other lists.

High-level estimate: S (about 1–2 weeks for one engineer, 12 story points across 5 stories).

## Goals
- Allow Tasklist users to permanently clear all completed tasks (including starred completed tasks) in the active list with one confirmed action.
- Isolate deletion to `status = 'done'` rows within the active `listId`, preserving open tasks in that list and all tasks in other lists.
- Keep API response latency under 1,000 ms for up to 500 completed tasks alongside open tasks using a composite SQLite index and single-entry structured audit logging.
- Prevent accidental deletion, invalid nested interactive controls, stale-list overwrites on list switching, and filter/pagination confusion through explicit confirmation copy, keyboard-accessible sibling controls, concurrency guards, and post-delete server re-sync.
- Keep `docs/openapi.yaml`, Swagger UI (`/docs/`), and CI linting synchronized with the server implementation.

## User stories
- **TAS-51**: Bulk-delete completed tasks backend API endpoint (3 pts)
- **TAS-52**: OpenAPI 3.1 contract update for bulk-delete endpoint (1 pt)
- **TAS-53**: Web API client and active-list bulk-delete state management (3 pts)
- **TAS-54**: "Delete all completed" UI control and confirmation step in Done section (3 pts)
- **TAS-55**: End-to-end and latency verification for bulk-deleting completed tasks (2 pts)

## Jira
- Epic: TAS-49 (Task Lifecycle and List Cleanup)
- Feature: TAS-50 (Delete All Completed Tasks in Active List)
- Stories: TAS-51, TAS-52, TAS-53, TAS-54, TAS-55

## Out of scope
- Deleting completed tasks across multiple or all lists at once.
- Undo, soft-delete, or trash/archive functionality.
- Deleting open tasks or multi-select deletion of arbitrary tasks.
