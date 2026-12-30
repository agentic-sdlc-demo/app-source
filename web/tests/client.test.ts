import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, deleteCompletedTasks } from "../src/api/client";

describe("deleteCompletedTasks client helper", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sends DELETE /api/lists/:listId/tasks/completed and resolves deletedCount on 200", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ deletedCount: 4 }),
    } as Response);

    const result = await deleteCompletedTasks("list-123");
    expect(fetchSpy).toHaveBeenCalledWith("/api/lists/list-123/tasks/completed", { method: "DELETE" });
    expect(result).toEqual({ deletedCount: 4 });
  });

  it("throws ApiError with not_found on 404", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: false,
      status: 404,
      json: async () => ({ error: { code: "not_found", message: "List not found" } }),
    } as Response);

    await expect(deleteCompletedTasks("missing")).rejects.toMatchObject({
      code: "not_found",
      message: "List not found",
    });
  });

  it("throws ApiError with rate_limited on 429", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: false,
      status: 429,
      json: async () => ({
        error: { code: "rate_limited", message: "Too many requests — try again shortly" },
      }),
    } as Response);

    await expect(deleteCompletedTasks("list-123")).rejects.toMatchObject({
      code: "rate_limited",
      message: "Too many requests — try again shortly",
    });
  });

  it("throws ApiError with internal_error on 500 JSON response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => ({
        error: { code: "internal_error", message: "Something went wrong" },
      }),
    } as Response);

    const err = await deleteCompletedTasks("list-123").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("internal_error");
    expect((err as ApiError).message).toBe("Something went wrong");
  });

  it("falls back to unknown_error on non-JSON 500 response", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: false,
      status: 500,
      json: async () => {
        throw new SyntaxError("Unexpected token < in JSON");
      },
    } as unknown as Response);

    const err = await deleteCompletedTasks("list-123").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("unknown_error");
    expect((err as ApiError).message).toBe("Something went wrong");
  });
});
