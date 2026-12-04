import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { List } from "../src/api/client";
import { ListStarToggle } from "../src/components/ListStarToggle";

const unstarredList: List = {
  id: "l1",
  name: "Groceries",
  starred: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const starredList: List = {
  id: "l1",
  name: "Groceries",
  starred: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

describe("ListStarToggle (TAS-30)", () => {
  it("renders outline star with aria-label='Star <name>' when unstarred", () => {
    render(<ListStarToggle list={unstarredList} onToggle={vi.fn()} />);
    const btn = screen.getByRole("button", { name: "Star Groceries" });
    expect(btn).toBeInTheDocument();
    expect(btn.querySelector(".star-icon.outline")).toBeInTheDocument();
  });

  it("renders filled star with aria-label='Unstar <name>' when starred", () => {
    render(<ListStarToggle list={starredList} onToggle={vi.fn()} />);
    const btn = screen.getByRole("button", { name: "Unstar Groceries" });
    expect(btn).toBeInTheDocument();
    expect(btn.querySelector(".star-icon.filled")).toBeInTheDocument();
  });

  it("dispatches onToggle with list id and inverted boolean when clicked", async () => {
    const onToggle = vi.fn().mockResolvedValue(undefined);
    render(<ListStarToggle list={unstarredList} onToggle={onToggle} />);
    const btn = screen.getByRole("button", { name: "Star Groceries" });
    fireEvent.click(btn);
    expect(onToggle).toHaveBeenCalledWith("l1", true);
  });

  it("disables during in-flight mutations", async () => {
    let resolvePromise: () => void = () => {};
    const pendingPromise = new Promise<void>((resolve) => {
      resolvePromise = resolve;
    });
    const onToggle = vi.fn().mockReturnValue(pendingPromise);

    render(<ListStarToggle list={unstarredList} onToggle={onToggle} />);
    const btn = screen.getByRole("button", { name: "Star Groceries" });

    fireEvent.click(btn);
    expect(btn).toBeDisabled();

    // Clicking again while pending does not dispatch another onToggle
    fireEvent.click(btn);
    expect(onToggle).toHaveBeenCalledTimes(1);

    resolvePromise();
  });

  it("ignores clicks and renders disabled when disabled prop is true", () => {
    const onToggle = vi.fn();
    render(<ListStarToggle list={unstarredList} onToggle={onToggle} disabled={true} />);
    const btn = screen.getByRole("button", { name: "Star Groceries" });
    expect(btn).toBeDisabled();
    fireEvent.click(btn);
    expect(onToggle).not.toHaveBeenCalled();
  });
});
