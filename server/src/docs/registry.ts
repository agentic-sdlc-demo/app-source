import { OpenAPIRegistry, extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { z } from "zod";

extendZodWithOpenApi(z);

export const registry = new OpenAPIRegistry();

// Error response envelope helper
export function createErrorResponseSchema<T extends string>(code: T, messageExample: string) {
  return z
    .object({
      error: z.object({
        code: z.literal(code).openapi({ example: code, description: "Machine-readable error code" }),
        message: z.string().openapi({ example: messageExample, description: "Human-readable error description" }),
      }),
    })
    .openapi({ description: `Error response for ${code}` });
}

// Standard Error Components (TAS-18)
export const ValidationErrorSchema = registry.register(
  "ValidationError",
  createErrorResponseSchema("validation_error", "title: Required")
);

export const NotFoundErrorSchema = registry.register(
  "NotFoundError",
  createErrorResponseSchema("not_found", "Task not found")
);

export const ConflictAlreadyDoneSchema = registry.register(
  "ConflictAlreadyDoneError",
  createErrorResponseSchema("already_done", "Task is already complete")
);

export const ConflictAlreadyOpenSchema = registry.register(
  "ConflictAlreadyOpenError",
  createErrorResponseSchema("already_open", "Task is already open")
);

export const RateLimitedErrorSchema = registry.register(
  "RateLimitedError",
  createErrorResponseSchema("rate_limited", "Too many requests")
);

export const InternalErrorSchema = registry.register(
  "InternalError",
  createErrorResponseSchema("internal_error", "Something went wrong")
);

// Enums
export const PriorityEnum = z.enum(["low", "medium", "high"]);
export const StatusEnum = z.enum(["open", "done"]);

// Models (TAS-18)
export const ListSchema = registry.register(
  "List",
  z.object({
    id: z.string().uuid().openapi({ example: "123e4567-e89b-12d3-a456-426614174000", description: "Unique list identifier" }),
    name: z.string().min(1).max(100).openapi({ example: "Work Tasks", description: "List name" }),
    createdAt: z.string().datetime().openapi({ example: "2026-03-30T12:00:00.000Z", description: "ISO-8601 creation timestamp" }),
    updatedAt: z.string().datetime().openapi({ example: "2026-03-30T12:00:00.000Z", description: "ISO-8601 last update timestamp" }),
  })
);

export const TaskSchema = registry.register(
  "Task",
  z.object({
    id: z.string().uuid().openapi({ example: "123e4567-e89b-12d3-a456-426614174001", description: "Unique task identifier" }),
    listId: z.string().uuid().openapi({ example: "123e4567-e89b-12d3-a456-426614174000", description: "Identifier of the containing list" }),
    title: z.string().min(1).max(200).openapi({ example: "Submit quarterly report", description: "Task title" }),
    status: StatusEnum.openapi({ example: "open", description: "Current status" }),
    priority: PriorityEnum.openapi({ example: "medium", description: "Task priority" }),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().openapi({ example: "2026-04-15", description: "Due date in YYYY-MM-DD format, or null" }),
    createdAt: z.string().datetime().openapi({ example: "2026-03-30T12:00:00.000Z", description: "ISO-8601 creation timestamp" }),
    updatedAt: z.string().datetime().openapi({ example: "2026-03-30T12:00:00.000Z", description: "ISO-8601 last update timestamp" }),
    completedAt: z.string().datetime().nullable().openapi({ example: null, description: "ISO-8601 completion timestamp, or null if open" }),
  })
);

// Pagination Query Schema
export const PaginationQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50).openapi({ description: "Maximum number of items to return", example: 50 }),
  offset: z.coerce.number().int().min(0).default(0).openapi({ description: "Number of items to skip", example: 0 }),
});

export const TasksQuerySchema = PaginationQuerySchema.extend({
  status: StatusEnum.optional().openapi({ description: "Filter by task status", example: "open" }),
  priority: PriorityEnum.optional().openapi({ description: "Filter by task priority", example: "medium" }),
  dueBefore: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().openapi({ description: "Filter tasks due before this date (YYYY-MM-DD)", example: "2026-04-30" }),
});

// Request Body Schemas
export const CreateListBodySchema = registry.register(
  "CreateListRequest",
  z.object({
    name: z.string().trim().min(1).max(100).openapi({ example: "Groceries", description: "List title" }),
  }).strict()
);

export const CreateTaskBodySchema = registry.register(
  "CreateTaskRequest",
  z.object({
    title: z.string().trim().min(1).max(200).openapi({ example: "Buy oat milk", description: "Task title" }),
    priority: PriorityEnum.optional().default("medium").openapi({ description: "Task priority", default: "medium" }),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().openapi({ example: "2026-04-01", description: "Due date in YYYY-MM-DD format" }),
  }).strict()
);

export const PatchTaskBodySchema = registry.register(
  "PatchTaskRequest",
  z.object({
    title: z.string().trim().min(1).max(200).optional().openapi({ example: "Buy almond milk" }),
    priority: PriorityEnum.optional().openapi({ example: "high" }),
    dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().openapi({ example: "2026-04-02" }),
  }).strict().openapi({ description: "At least one property must be provided" })
);

// Route Operations Registration

// 1. GET /healthz (TAS-19)
registry.registerPath({
  method: "get",
  path: "/healthz",
  operationId: "getHealth",
  summary: "Liveness check",
  description: "Check server health and availability.",
  responses: {
    200: {
      description: "Server is healthy",
      content: {
        "application/json": {
          schema: z.object({
            status: z.literal("ok").openapi({ example: "ok", description: "Health status" }),
          }),
        },
      },
    },
    500: {
      description: "Internal server error",
      content: {
        "application/json": {
          schema: InternalErrorSchema,
        },
      },
    },
  },
});

// 2. GET /api/lists (TAS-19)
registry.registerPath({
  method: "get",
  path: "/api/lists",
  operationId: "getLists",
  summary: "List lists",
  description: "Retrieve a paginated list of task lists.",
  request: {
    query: PaginationQuerySchema,
  },
  responses: {
    200: {
      description: "Lists retrieved successfully",
      content: {
        "application/json": {
          schema: z.object({
            items: z.array(ListSchema),
            total: z.number().int().openapi({ description: "Total count of lists", example: 1 }),
          }),
        },
      },
    },
    400: {
      description: "Validation error",
      content: {
        "application/json": {
          schema: ValidationErrorSchema,
        },
      },
    },
    500: {
      description: "Internal server error",
      content: {
        "application/json": {
          schema: InternalErrorSchema,
        },
      },
    },
  },
});

// 3. POST /api/lists (TAS-19)
registry.registerPath({
  method: "post",
  path: "/api/lists",
  operationId: "createList",
  summary: "Create list",
  description: "Create a new task list.",
  request: {
    body: {
      description: "New list payload",
      required: true,
      content: {
        "application/json": {
          schema: CreateListBodySchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: "List created successfully",
      headers: z.object({
        Location: z.string().openapi({ description: "URL of the created list", example: "/api/lists/123e4567-e89b-12d3-a456-426614174000" }),
      }),
      content: {
        "application/json": {
          schema: ListSchema,
        },
      },
    },
    400: {
      description: "Validation error",
      content: {
        "application/json": {
          schema: ValidationErrorSchema,
        },
      },
    },
    429: {
      description: "Rate limit exceeded",
      content: {
        "application/json": {
          schema: RateLimitedErrorSchema,
        },
      },
    },
    500: {
      description: "Internal server error",
      content: {
        "application/json": {
          schema: InternalErrorSchema,
        },
      },
    },
  },
});

// 4. GET /api/lists/{listId}/tasks (TAS-20)
registry.registerPath({
  method: "get",
  path: "/api/lists/{listId}/tasks",
  operationId: "getTasks",
  summary: "Get tasks for list",
  description: "Retrieve a paginated list of tasks within a specific list, optionally filtered by status, priority, or due date.",
  request: {
    params: z.object({
      listId: z.string().uuid().openapi({ description: "Identifier of the list", example: "123e4567-e89b-12d3-a456-426614174000" }),
    }),
    query: TasksQuerySchema,
  },
  responses: {
    200: {
      description: "Tasks retrieved successfully",
      content: {
        "application/json": {
          schema: z.object({
            items: z.array(TaskSchema),
            total: z.number().int().openapi({ description: "Total count matching query", example: 1 }),
          }),
        },
      },
    },
    400: {
      description: "Validation error",
      content: {
        "application/json": {
          schema: ValidationErrorSchema,
        },
      },
    },
    404: {
      description: "List not found",
      content: {
        "application/json": {
          schema: NotFoundErrorSchema,
        },
      },
    },
    500: {
      description: "Internal server error",
      content: {
        "application/json": {
          schema: InternalErrorSchema,
        },
      },
    },
  },
});

// 5. POST /api/lists/{listId}/tasks (TAS-20)
registry.registerPath({
  method: "post",
  path: "/api/lists/{listId}/tasks",
  operationId: "createTask",
  summary: "Create task in list",
  description: "Create a new task in the specified list.",
  request: {
    params: z.object({
      listId: z.string().uuid().openapi({ description: "Identifier of the list", example: "123e4567-e89b-12d3-a456-426614174000" }),
    }),
    body: {
      description: "New task payload",
      required: true,
      content: {
        "application/json": {
          schema: CreateTaskBodySchema,
        },
      },
    },
  },
  responses: {
    201: {
      description: "Task created successfully",
      headers: z.object({
        Location: z.string().openapi({ description: "URL of the created task", example: "/api/tasks/123e4567-e89b-12d3-a456-426614174001" }),
      }),
      content: {
        "application/json": {
          schema: TaskSchema,
        },
      },
    },
    400: {
      description: "Validation error",
      content: {
        "application/json": {
          schema: ValidationErrorSchema,
        },
      },
    },
    404: {
      description: "List not found",
      content: {
        "application/json": {
          schema: NotFoundErrorSchema,
        },
      },
    },
    429: {
      description: "Rate limit exceeded",
      content: {
        "application/json": {
          schema: RateLimitedErrorSchema,
        },
      },
    },
    500: {
      description: "Internal server error",
      content: {
        "application/json": {
          schema: InternalErrorSchema,
        },
      },
    },
  },
});

// 6. PATCH /api/tasks/{id} (TAS-20)
registry.registerPath({
  method: "patch",
  path: "/api/tasks/{id}",
  operationId: "patchTask",
  summary: "Update task",
  description: "Update mutable properties of an existing task.",
  request: {
    params: z.object({
      id: z.string().uuid().openapi({ description: "Identifier of the task", example: "123e4567-e89b-12d3-a456-426614174001" }),
    }),
    body: {
      description: "Task update payload",
      required: true,
      content: {
        "application/json": {
          schema: PatchTaskBodySchema,
        },
      },
    },
  },
  responses: {
    200: {
      description: "Task updated successfully",
      content: {
        "application/json": {
          schema: TaskSchema,
        },
      },
    },
    400: {
      description: "Validation error",
      content: {
        "application/json": {
          schema: ValidationErrorSchema,
        },
      },
    },
    404: {
      description: "Task not found",
      content: {
        "application/json": {
          schema: NotFoundErrorSchema,
        },
      },
    },
    429: {
      description: "Rate limit exceeded",
      content: {
        "application/json": {
          schema: RateLimitedErrorSchema,
        },
      },
    },
    500: {
      description: "Internal server error",
      content: {
        "application/json": {
          schema: InternalErrorSchema,
        },
      },
    },
  },
});

// 7. DELETE /api/tasks/{id} (TAS-20)
registry.registerPath({
  method: "delete",
  path: "/api/tasks/{id}",
  operationId: "deleteTask",
  summary: "Delete task",
  description: "Delete a task by identifier.",
  request: {
    params: z.object({
      id: z.string().uuid().openapi({ description: "Identifier of the task", example: "123e4567-e89b-12d3-a456-426614174001" }),
    }),
  },
  responses: {
    204: {
      description: "Task deleted successfully",
    },
    404: {
      description: "Task not found",
      content: {
        "application/json": {
          schema: NotFoundErrorSchema,
        },
      },
    },
    429: {
      description: "Rate limit exceeded",
      content: {
        "application/json": {
          schema: RateLimitedErrorSchema,
        },
      },
    },
    500: {
      description: "Internal server error",
      content: {
        "application/json": {
          schema: InternalErrorSchema,
        },
      },
    },
  },
});

// 8. POST /api/tasks/{id}/complete (TAS-20)
registry.registerPath({
  method: "post",
  path: "/api/tasks/{id}/complete",
  operationId: "completeTask",
  summary: "Mark task complete",
  description: "Mark an open task as completed.",
  request: {
    params: z.object({
      id: z.string().uuid().openapi({ description: "Identifier of the task", example: "123e4567-e89b-12d3-a456-426614174001" }),
    }),
  },
  responses: {
    200: {
      description: "Task marked complete",
      content: {
        "application/json": {
          schema: TaskSchema,
        },
      },
    },
    404: {
      description: "Task not found",
      content: {
        "application/json": {
          schema: NotFoundErrorSchema,
        },
      },
    },
    409: {
      description: "Task is already complete",
      content: {
        "application/json": {
          schema: ConflictAlreadyDoneSchema,
        },
      },
    },
    429: {
      description: "Rate limit exceeded",
      content: {
        "application/json": {
          schema: RateLimitedErrorSchema,
        },
      },
    },
    500: {
      description: "Internal server error",
      content: {
        "application/json": {
          schema: InternalErrorSchema,
        },
      },
    },
  },
});

// 9. POST /api/tasks/{id}/reopen (TAS-20)
registry.registerPath({
  method: "post",
  path: "/api/tasks/{id}/reopen",
  operationId: "reopenTask",
  summary: "Reopen completed task",
  description: "Reopen a previously completed task.",
  request: {
    params: z.object({
      id: z.string().uuid().openapi({ description: "Identifier of the task", example: "123e4567-e89b-12d3-a456-426614174001" }),
    }),
  },
  responses: {
    200: {
      description: "Task reopened",
      content: {
        "application/json": {
          schema: TaskSchema,
        },
      },
    },
    404: {
      description: "Task not found",
      content: {
        "application/json": {
          schema: NotFoundErrorSchema,
        },
      },
    },
    409: {
      description: "Task is already open",
      content: {
        "application/json": {
          schema: ConflictAlreadyOpenSchema,
        },
      },
    },
    429: {
      description: "Rate limit exceeded",
      content: {
        "application/json": {
          schema: RateLimitedErrorSchema,
        },
      },
    },
    500: {
      description: "Internal server error",
      content: {
        "application/json": {
          schema: InternalErrorSchema,
        },
      },
    },
  },
});
