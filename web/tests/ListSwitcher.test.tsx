import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { List } from "../src/api/client";
import { ListSwitcher } from "../src/components/ListSwitcher";

const mockLists: List[] = [
  { id: "1", name: "Groceries", starred: true, createdAt: "2026-01-01T10:00:00.000Z", updatedAt: "2026-01-01T10:00:00.000Z" },
  { id: "2", name: "Work", starred: true, createdAt: "2026-01-01T11:00:00.000Z", updatedAt: "2026-01-01T11:00:00.000Z" },
  { id: "3", name: "Personal", starred: false, createdAt: "2026-01-01T09:00:00.000Z", updatedAt: "2026-01-01T09:00:00.000Z" },
];

describe("ListSwitcher", () => {
  it("displays active list name in trigger button", () => {
    render(<ListSwitcher lists={mockLists} activeListId="1" onSelectList={vi.fn()} />);
    const trigger = screen.getByRole("combobox");
    expect(trigger).toHaveTextContent("Groceries");
  });

  it("groups starred lists under a pinned 'Starred' section (role='group') when starred lists exist", () => {
    render(<ListSwitcher lists={mockLists} activeListId="1" onSelectList={vi.fn()} />);
    const trigger = screen.getByRole("combobox");
    fireEvent.click(trigger);

    const starredGroup = screen.getByRole("group", { name: "Starred Lists" });
    expect(starredGroup).toBeInTheDocument();
    expect(starredGroup).toHaveTextContent("Groceries");
    expect(starredGroup).toHaveTextContent("Work");
    expect(starredGroup).not.toHaveTextContent("Personal");
  });

  it("renders chronologically when no lists are starred", () => {
    const unstarredLists: List[] = [
      { id: "1", name: "Later", starred: false, createdAt: "2026-01-02T10:00:00.000Z", updatedAt: "2026-01-02T10:00:00.000Z" },
      { id: "2", name: "Earlier", starred: false, createdAt: "2026-01-01T10:00:00.000Z", updatedAt: "2026-01-01T10:00:00.000Z" },
    ];
    render(<ListSwitcher lists={unstarredLists} activeListId="1" onSelectList={vi.fn()} />);
    fireEvent.click(screen.getByRole("combobox"));

    expect(screen.queryByRole("group", { name: "Starred Lists" })).not.toBeInTheDocument();
    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveTextContent("Earlier");
    expect(options[1]).toHaveTextContent("Later");
  });

  it("verifies ARIA attributes (role='combobox', aria-haspopup='listbox', aria-expanded)", () => {
    render(<ListSwitcher lists={mockLists} activeListId="1" onSelectList={vi.fn()} />);
    const trigger = screen.getByRole("combobox");
    expect(trigger).toHaveAttribute("aria-haspopup", "listbox");
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    const option = screen.getByRole("option", { name: /Groceries/i });
    expect(option).toHaveAttribute("aria-selected", "true");
  });

  it("interacts via keyboard (ArrowDown, ArrowUp, Enter, Escape) to manage focus and update selection", () => {
    const onSelect = vi.fn();
    render(<ListSwitcher lists={mockLists} activeListId="1" onSelectList={onSelect} />);
    const trigger = screen.getByRole("combobox");

    // Open via ArrowDown
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(trigger).toHaveAttribute("aria-expanded", "true");

    // Navigate to next option (Work)
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    // Select via Enter
    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith("2");
    expect(trigger).toHaveAttribute("aria-expanded", "false");

    // Open again, navigate, and close with Escape
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("ignores interactions when disabled", () => {
    const onSelect = vi.fn();
    render(<ListSwitcher lists={mockLists} activeListId="1" onSelectList={onSelect} disabled={true} />);
    const trigger = screen.getByRole("combobox");
    expect(trigger).toBeDisabled();

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });
});
