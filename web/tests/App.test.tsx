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
