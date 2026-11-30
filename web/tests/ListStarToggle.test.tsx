import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { List } from "../src/api/client";
import { ListStarToggle } from "../src/components/ListStarToggle";

const unstarredList: List = {
  id: "l1",
  name: "My Tasks",
  starred: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const starredList: List = {
  id: "l2",
  name: "Groceries",
  starred: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("ListStarToggle", () => {
  it("displays outline star with aria-label='Star <name>' when unstarred", () => {
    render(<ListStarToggle list={unstarredList} onToggle={vi.fn()} />);
    const btn = screen.getByRole("button", { name: "Star My Tasks" });
    expect(btn).toBeInTheDocument();
    expect(btn).toHaveTextContent("☆");
  });

  it("displays filled star with aria-label='Unstar <name>' when starred", () => {
    render(<ListStarToggle list={starredList} onToggle={vi.fn()} />);
    const btn = screen.getByRole("button", { name: "Unstar Groceries" });
    expect(btn).toBeInTheDocument();
    expect(btn).toHaveTextContent("★");
  });

  it("dispatches onToggle with inverted boolean on click", async () => {
    const onToggle = vi.fn().mockResolvedValue(undefined);
    render(<ListStarToggle list={unstarredList} onToggle={onToggle} />);
    const btn = screen.getByRole("button", { name: "Star My Tasks" });
    fireEvent.click(btn);
    expect(onToggle).toHaveBeenCalledWith("l1", true);
  });

  it("disables during in-flight requests", async () => {
    let resolvePromise: () => void = () => {};
    const pendingPromise = new Promise<void>((resolve) => {
      resolvePromise = resolve;
    });
    const onToggle = vi.fn().mockReturnValue(pendingPromise);

    render(<ListStarToggle list={unstarredList} onToggle={onToggle} />);
    const btn = screen.getByRole("button", { name: "Star My Tasks" });
    fireEvent.click(btn);

    expect(btn).toBeDisabled();
    // Subsequent click should not dispatch onToggle again
    fireEvent.click(btn);
    expect(onToggle).toHaveBeenCalledTimes(1);

    resolvePromise();
    await vi.waitFor(() => {
      expect(btn).not.toBeDisabled();
    });
  });

  it("honors disabled prop", () => {
    const onToggle = vi.fn();
    render(<ListStarToggle list={unstarredList} onToggle={onToggle} disabled={true} />);
    const btn = screen.getByRole("button", { name: "Star My Tasks" });
    expect(btn).toBeDisabled();
    fireEvent.click(btn);
    expect(onToggle).not.toHaveBeenCalled();
  });
});
