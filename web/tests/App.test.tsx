import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as client from "../src/api/client";
import App from "../src/App";

vi.mock("../src/api/client", async () => {
  const actual = await vi.importActual<typeof client>("../src/api/client");
  return {
    ...actual,
    getLists: vi.fn(),
    updateList: vi.fn(),
    getDefaultList: vi.fn(),
    listTasks: vi.fn(),
    createTask: vi.fn(),
    updateTask: vi.fn(),
    completeTask: vi.fn(),
    reopenTask: vi.fn(),
    deleteTask: vi.fn(),
    deleteCompletedTasks: vi.fn(),
  };
});

const mockLists: client.List[] = [
  {
    id: "l1",
    name: "Groceries",
    starred: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "l2",
    name: "Work Tasks",
    starred: true,
    createdAt: "2026-01-02T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
  },
];

function makeTask(overrides: Partial<client.Task>): client.Task {
  return {
    id: "t1",
    listId: "l1",
    title: "Task",
    status: "open",
    priority: "medium",
    dueDate: null,
    starred: false,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    completedAt: null,
    ...overrides,
  };
}

describe("App (TAS-28, TAS-30, TAS-31)", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(client.getLists).mockResolvedValue({ items: mockLists, total: mockLists.length });
    vi.mocked(client.listTasks).mockResolvedValue([]);
  });

  it("loads lists on mount, resolves active list from localStorage, and fetches tasks", async () => {
    localStorage.setItem("tasklist:activeListId", "l2");
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("combobox")).toHaveTextContent("Work Tasks");
      // Tasks load in a separate effect after activeListId is set, so wait for it too.
      expect(client.listTasks).toHaveBeenCalledWith("l2", expect.any(Object));
    });
  });

  it("falls back to the first available list when localStorage is empty or invalid", async () => {
    localStorage.setItem("tasklist:activeListId", "non-existent-id");
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("combobox")).toHaveTextContent("Groceries");
      expect(client.listTasks).toHaveBeenCalledWith("l1", expect.any(Object));
    });
    expect(localStorage.getItem("tasklist:activeListId")).toBe("l1");
  });

  it("switches active list, persists to localStorage, and fetches tasks for new list", async () => {
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("combobox")).toHaveTextContent("Groceries");
    });

    fireEvent.click(screen.getByRole("combobox"));
    const option = screen.getByRole("option", { name: /Work Tasks/ });
    fireEvent.click(option);

    expect(screen.getByRole("combobox")).toHaveTextContent("Work Tasks");
    expect(localStorage.getItem("tasklist:activeListId")).toBe("l2");
    expect(client.listTasks).toHaveBeenCalledWith("l2", expect.any(Object));
  });

  it("optimistically toggles star state immediately and rolls back on failure", async () => {
    let rejectUpdate: (reason: Error) => void = () => {};
    const updatePromise = new Promise<client.List>((_, reject) => {
      rejectUpdate = reject;
    });
    vi.mocked(client.updateList).mockReturnValue(updatePromise);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Star Groceries" })).toBeInTheDocument();
    });

    const starBtn = screen.getByRole("button", { name: "Star Groceries" });
    fireEvent.click(starBtn);

    // Optimistic update occurs immediately (<100ms)
    expect(screen.getByRole("button", { name: "Unstar Groceries" })).toBeInTheDocument();

    // Server update fails
    await act(async () => {
      rejectUpdate(new Error("Network Error"));
    });

    // Local state rolls back and error toast is displayed
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Star Groceries" })).toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent("Couldn't update list starred status");
    });
  });

  it("renders ErrorState and retries when list fetch fails", async () => {
    vi.mocked(client.getLists).mockRejectedValueOnce(new client.ApiError("network_error", "Server unavailable"));

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("Server unavailable");
    });

    vi.mocked(client.getLists).mockResolvedValueOnce({ items: mockLists, total: mockLists.length });
    const retryBtn = screen.getByRole("button", { name: "Retry" });
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByRole("combobox")).toHaveTextContent("Groceries");
    });
  });
});

describe("App bulk delete completed tasks", () => {
  const l1Open = makeTask({ id: "t-open", listId: "l1", title: "Buy eggs", status: "open" });
  const l1Done1 = makeTask({
    id: "t-done-1",
    listId: "l1",
    title: "Buy bread",
    status: "done",
    completedAt: "2026-01-02T00:00:00.000Z",
  });
  const l1Done2 = makeTask({
    id: "t-done-2",
    listId: "l1",
    title: "Buy coffee",
    status: "done",
    starred: true,
    completedAt: "2026-01-03T00:00:00.000Z",
  });
  const l2Done = makeTask({
    id: "t-l2-done",
    listId: "l2",
    title: "Ship report",
    status: "done",
    completedAt: "2026-01-04T00:00:00.000Z",
  });

  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    vi.mocked(client.getLists).mockResolvedValue({ items: mockLists, total: mockLists.length });
    vi.mocked(client.listTasks).mockResolvedValue([l1Open, l1Done1, l1Done2]);
    vi.mocked(client.deleteCompletedTasks).mockResolvedValue({ deletedCount: 2 });
  });

  it("calls deleteCompletedTasks, refreshes tasks, and shows plural, singular, and zero toasts", async () => {
    // Plural toast
    vi.mocked(client.listTasks)
      .mockResolvedValueOnce([l1Open, l1Done1, l1Done2])
      .mockResolvedValueOnce([l1Open]);

    const { unmount: unmountPlural } = render(<App />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Delete all completed" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete all" }));

    await waitFor(() => {
      expect(client.deleteCompletedTasks).toHaveBeenCalledWith("l1");
      expect(screen.getByRole("status")).toHaveTextContent("Deleted 2 completed tasks");
      expect(screen.queryByText(/^Done \(\d+\)$/)).not.toBeInTheDocument();
      expect(screen.getByText("Buy eggs")).toBeInTheDocument();
    });
    unmountPlural();

    // Singular toast
    vi.mocked(client.deleteCompletedTasks).mockResolvedValueOnce({ deletedCount: 1 });
    vi.mocked(client.listTasks)
      .mockResolvedValueOnce([l1Open, l1Done1])
      .mockResolvedValueOnce([l1Open]);
    const { unmount: unmountSingular } = render(<App />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Delete all completed" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete all" }));
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("Deleted 1 completed task");
    });
    unmountSingular();

    // Zero toast
    vi.mocked(client.deleteCompletedTasks).mockResolvedValueOnce({ deletedCount: 0 });
    vi.mocked(client.listTasks)
      .mockResolvedValueOnce([l1Open, l1Done1])
      .mockResolvedValueOnce([l1Open]);
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Delete all completed" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete all" }));
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("No completed tasks to delete");
    });
  });

  it("prevents duplicate deleteCompletedTasks calls while a request is pending", async () => {
    let resolveDelete: (value: client.DeleteCompletedTasksResult) => void = () => {};
    vi.mocked(client.deleteCompletedTasks).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveDelete = resolve;
      }),
    );

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Delete all completed" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));
    const confirmBtn = screen.getByRole("button", { name: "Yes, delete all" });
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    expect(client.deleteCompletedTasks).toHaveBeenCalledTimes(1);
    expect(confirmBtn).toBeDisabled();

    await act(async () => {
      resolveDelete({ deletedCount: 2 });
    });
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("Deleted 2 completed tasks");
    });
  });

  it("passes isFiltered copy when priority, overdue, or dueToday filter is active", async () => {
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Delete all completed" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "high" }));
    await waitFor(() => {
      expect(client.listTasks).toHaveBeenCalledWith(
        "l1",
        expect.objectContaining({ priority: "high" }),
      );
    });

    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));
    expect(
      screen.getByText(/completed tasks hidden by active filters/i),
    ).toBeInTheDocument();
  });

  it("hides Done section and Delete all completed when Open status filter is active", async () => {
    vi.mocked(client.listTasks).mockImplementation(async (_listId, filters) => {
      if (filters?.status === "open") return [l1Open];
      return [l1Open, l1Done1];
    });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Delete all completed" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    await waitFor(() => {
      expect(screen.queryByText(/^Done \(\d+\)$/)).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Delete all completed" })).not.toBeInTheDocument();
    });
  });

  it("refreshes with latest filters via loadTasksRef when filter is toggled while DELETE is in flight", async () => {
    let resolveDelete: (value: client.DeleteCompletedTasksResult) => void = () => {};
    vi.mocked(client.deleteCompletedTasks).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveDelete = resolve;
      }),
    );

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Delete all completed" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete all" }));

    // Toggle priority filter while DELETE is still in flight
    fireEvent.click(screen.getByRole("button", { name: "high" }));
    await waitFor(() => {
      expect(client.listTasks).toHaveBeenCalledWith(
        "l1",
        expect.objectContaining({ priority: "high" }),
      );
    });

    vi.mocked(client.listTasks).mockClear();
    vi.mocked(client.listTasks).mockResolvedValueOnce([l1Open]);

    await act(async () => {
      resolveDelete({ deletedCount: 2 });
    });

    await waitFor(() => {
      expect(client.listTasks).toHaveBeenCalledWith(
        "l1",
        expect.objectContaining({ priority: "high" }),
      );
      expect(screen.getByRole("status")).toHaveTextContent("Deleted 2 completed tasks");
    });
  });

  it("resets inline confirmation when switching lists mid-confirmation", async () => {
    vi.mocked(client.listTasks).mockImplementation(async (id) =>
      id === "l2" ? [l2Done] : [l1Open, l1Done1],
    );

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Delete all completed" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));
    expect(screen.getByRole("button", { name: "Yes, delete all" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.click(screen.getByRole("option", { name: /Work Tasks/ }));

    await waitFor(() => {
      expect(screen.getByRole("combobox")).toHaveTextContent("Work Tasks");
      expect(screen.queryByRole("button", { name: "Yes, delete all" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Delete all completed" })).toBeInTheDocument();
    });
  });

  it("keeps List B enabled and untouched when List A delete resolves or rejects mid-flight", async () => {
    vi.mocked(client.listTasks).mockImplementation(async (id) =>
      id === "l2" ? [l2Done] : [l1Open, l1Done1],
    );

    let resolveDelete: (value: client.DeleteCompletedTasksResult) => void = () => {};
    vi.mocked(client.deleteCompletedTasks).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveDelete = resolve;
      }),
    );

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Delete all completed" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete all" }));

    // Switch to List B while List A delete is in flight
    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.click(screen.getByRole("option", { name: /Work Tasks/ }));

    await waitFor(() => {
      expect(screen.getByText("Ship report")).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Delete all completed" })).not.toBeDisabled();

    // Switching back to List A while still in flight shows List A disabled
    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.click(screen.getByRole("option", { name: /Groceries/ }));
    await waitFor(() => {
      expect(screen.getByText("Buy eggs")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Delete all completed" })).toBeDisabled();
    });

    // Switch back to List B before resolving List A's request
    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.click(screen.getByRole("option", { name: /Work Tasks/ }));
    await waitFor(() => {
      expect(screen.getByText("Ship report")).toBeInTheDocument();
    });

    vi.mocked(client.listTasks).mockClear();

    await act(async () => {
      resolveDelete({ deletedCount: 1 });
    });

    // List B was not re-fetched or mutated and no toast appeared for List A
    expect(client.listTasks).not.toHaveBeenCalled();
    expect(screen.getByText("Ship report")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    // Also test rejection after switching lists
    let rejectDelete: (reason: Error) => void = () => {};
    vi.mocked(client.deleteCompletedTasks).mockReturnValueOnce(
      new Promise((_, reject) => {
        rejectDelete = reject;
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete all" }));

    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.click(screen.getByRole("option", { name: /Groceries/ }));
    await waitFor(() => {
      expect(screen.getByText("Buy eggs")).toBeInTheDocument();
    });

    await act(async () => {
      rejectDelete(new client.ApiError("internal_error", "Boom"));
    });

    expect(screen.getByText("Buy eggs")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("ignores stale listTasks responses that resolve out of order", async () => {
    let resolveL1: (tasks: client.Task[]) => void = () => {};
    vi.mocked(client.listTasks)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveL1 = resolve;
          }),
      )
      .mockResolvedValueOnce([l2Done]);

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole("combobox")).toHaveTextContent("Groceries");
      expect(client.listTasks).toHaveBeenCalledWith("l1", expect.any(Object));
    });

    // Switch to l2 before l1 resolves
    fireEvent.click(screen.getByRole("combobox"));
    fireEvent.click(screen.getByRole("option", { name: /Work Tasks/ }));

    await waitFor(() => {
      expect(screen.getByText("Ship report")).toBeInTheDocument();
    });

    // Now l1's stale response arrives late
    await act(async () => {
      resolveL1([l1Open, l1Done1]);
    });

    expect(screen.getByText("Ship report")).toBeInTheDocument();
    expect(screen.queryByText("Buy eggs")).not.toBeInTheDocument();
  });

  it("prunes done tasks locally with partial-success toast when post-delete refresh fails", async () => {
    vi.mocked(client.listTasks)
      .mockResolvedValueOnce([l1Open, l1Done1, l1Done2])
      .mockRejectedValueOnce(new Error("Temporary network blip"));
    vi.mocked(client.deleteCompletedTasks).mockResolvedValueOnce({ deletedCount: 2 });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Delete all completed" })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete all" }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        "Deleted 2 completed tasks, but couldn't refresh the list",
      );
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("Buy eggs")).toBeInTheDocument();
    expect(screen.queryByText(/^Done \(\d+\)$/)).not.toBeInTheDocument();
  });

  it("refreshes lists on 404 not_found and preserves tasks with toast on 429, 500, and network errors", async () => {
    // 404 not_found -> calls getLists()
    vi.mocked(client.deleteCompletedTasks).mockRejectedValueOnce(
      new client.ApiError("not_found", "List not found"),
    );

    const { unmount } = render(<App />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Delete all completed" })).toBeInTheDocument();
    });
    expect(client.getLists).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete all" }));

    await waitFor(() => {
      expect(client.getLists).toHaveBeenCalledTimes(2);
      expect(screen.getByRole("status")).toHaveTextContent("List not found");
    });
    unmount();

    // 429 rate_limited
    vi.mocked(client.deleteCompletedTasks).mockRejectedValueOnce(
      new client.ApiError("rate_limited", "Too many requests — try again shortly"),
    );
    const { unmount: unmount429 } = render(<App />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Delete all completed" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete all" }));
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("Too many requests — try again shortly");
    });
    expect(screen.getByText("Done (2)")).toBeInTheDocument();
    unmount429();

    // 500 internal_error
    vi.mocked(client.deleteCompletedTasks).mockRejectedValueOnce(
      new client.ApiError("internal_error", "Something went wrong"),
    );
    const { unmount: unmount500 } = render(<App />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Delete all completed" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete all" }));
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("Something went wrong");
    });
    expect(screen.getByText("Done (2)")).toBeInTheDocument();
    unmount500();

    // Generic network error
    vi.mocked(client.deleteCompletedTasks).mockRejectedValueOnce(new Error("Failed to fetch"));
    render(<App />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Delete all completed" })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, delete all" }));
    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent("Couldn't delete completed tasks");
    });
    expect(screen.getByText("Done (2)")).toBeInTheDocument();
  });
});
