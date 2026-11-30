import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "../src/App";
import * as client from "../src/api/client";

vi.mock("../src/api/client", async () => {
  const actual = await vi.importActual<typeof client>("../src/api/client");
  return {
    ...actual,
    getLists: vi.fn(),
    getDefaultList: vi.fn(),
    listTasks: vi.fn(),
    createTask: vi.fn(),
    updateTask: vi.fn(),
    completeTask: vi.fn(),
    reopenTask: vi.fn(),
    deleteTask: vi.fn(),
    updateList: vi.fn(),
  };
});

const mockLists: client.List[] = [
  { id: "l1", name: "My Tasks", starred: false, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
  { id: "l2", name: "Groceries", starred: true, createdAt: "2026-01-01T01:00:00.000Z", updatedAt: "2026-01-01T01:00:00.000Z" },
];

const mockTasks: client.Task[] = [
  {
    id: "t1",
    listId: "l1",
    title: "Initial Task",
    status: "open",
    priority: "medium",
    dueDate: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    completedAt: null,
  },
];

describe("App", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it("loads lists on mount, resolves active list, and fetches tasks", async () => {
    vi.mocked(client.getLists).mockResolvedValue({ items: mockLists, total: 2 });
    vi.mocked(client.getDefaultList).mockResolvedValue(mockLists[0]);
    vi.mocked(client.listTasks).mockResolvedValue(mockTasks);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("combobox")).toHaveTextContent("My Tasks");
      expect(screen.getByText("Initial Task")).toBeInTheDocument();
    });

    expect(client.getLists).toHaveBeenCalled();
    expect(client.listTasks).toHaveBeenCalledWith("l1", expect.any(Object));
  });

  it("restores activeListId from localStorage when valid", async () => {
    localStorage.setItem("tasklist:activeListId", "l2");
    vi.mocked(client.getLists).mockResolvedValue({ items: mockLists, total: 2 });
    vi.mocked(client.listTasks).mockResolvedValue([]);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("combobox")).toHaveTextContent("Groceries");
    });
    expect(client.listTasks).toHaveBeenCalledWith("l2", expect.any(Object));
  });

  it("switches active list and reloads tasks", async () => {
    vi.mocked(client.getLists).mockResolvedValue({ items: mockLists, total: 2 });
    vi.mocked(client.getDefaultList).mockResolvedValue(mockLists[0]);
    vi.mocked(client.listTasks).mockResolvedValue([]);

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("combobox")).toHaveTextContent("My Tasks");
    });

    // Open switcher
    fireEvent.click(screen.getByRole("combobox"));
    // Click Groceries
    fireEvent.click(screen.getByRole("option", { name: /Groceries/i }));

    await waitFor(() => {
      expect(screen.getByRole("combobox")).toHaveTextContent("Groceries");
    });
    expect(localStorage.getItem("tasklist:activeListId")).toBe("l2");
    expect(client.listTasks).toHaveBeenCalledWith("l2", expect.any(Object));
  });

  it("optimistically toggles active list star state and updates server", async () => {
    vi.mocked(client.getLists).mockResolvedValue({ items: mockLists, total: 2 });
    vi.mocked(client.getDefaultList).mockResolvedValue(mockLists[0]);
    vi.mocked(client.listTasks).mockResolvedValue([]);
    vi.mocked(client.updateList).mockResolvedValue({ ...mockLists[0], starred: true });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Star My Tasks" })).toBeInTheDocument();
    });

    const starBtn = screen.getByRole("button", { name: "Star My Tasks" });
    fireEvent.click(starBtn);

    // Optimistic immediate update (<100ms)
    expect(screen.getByRole("button", { name: "Unstar My Tasks" })).toBeInTheDocument();
    expect(client.updateList).toHaveBeenCalledWith("l1", { starred: true });
  });

  it("rolls back star toggle and shows toast on failure", async () => {
    vi.mocked(client.getLists).mockResolvedValue({ items: mockLists, total: 2 });
    vi.mocked(client.getDefaultList).mockResolvedValue(mockLists[0]);
    vi.mocked(client.listTasks).mockResolvedValue([]);
    vi.mocked(client.updateList).mockRejectedValue(new Error("Network Error"));

    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Star My Tasks" })).toBeInTheDocument();
    });

    const starBtn = screen.getByRole("button", { name: "Star My Tasks" });
    fireEvent.click(starBtn);

    // Reverts back to outline star and shows error toast
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Star My Tasks" })).toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent("Couldn't update list starred status");
    });
  });

  it("renders error state with retry on fetch failure", async () => {
    vi.mocked(client.getLists).mockRejectedValueOnce(new Error("Failed to load"));
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    vi.mocked(client.getLists).mockResolvedValue({ items: mockLists, total: 2 });
    vi.mocked(client.getDefaultList).mockResolvedValue(mockLists[0]);
    vi.mocked(client.listTasks).mockResolvedValue([]);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getByRole("combobox")).toBeInTheDocument();
    });
  });
});
