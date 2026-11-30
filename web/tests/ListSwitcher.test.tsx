import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { List } from "../src/api/client";
import { ListSwitcher } from "../src/components/ListSwitcher";

const mockLists: List[] = [
  {
    id: "l1",
    name: "Groceries",
    starred: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: "l2",
    name: "Work Tasks",
    starred: false,
    createdAt: "2026-01-02T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
  },
  {
    id: "l3",
    name: "Personal",
    starred: false,
    createdAt: "2026-01-03T00:00:00.000Z",
    updatedAt: "2026-01-03T00:00:00.000Z",
  },
];

describe("ListSwitcher (TAS-29)", () => {
  it("displays the active list name in the trigger button", () => {
    render(<ListSwitcher lists={mockLists} activeListId="l2" onSelectList={vi.fn()} />);
    expect(screen.getByRole("combobox")).toHaveTextContent("Work Tasks");
  });

  it("verifies combobox ARIA attributes on trigger", () => {
    render(<ListSwitcher lists={mockLists} activeListId="l1" onSelectList={vi.fn()} />);
    const trigger = screen.getByRole("combobox");
    expect(trigger).toHaveAttribute("aria-haspopup", "listbox");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("opens listbox popup on trigger click and updates aria-expanded", () => {
    render(<ListSwitcher lists={mockLists} activeListId="l1" onSelectList={vi.fn()} />);
    const trigger = screen.getByRole("combobox");
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
  });

  it("groups starred lists under a pinned 'Starred' section (role='group') when starred lists exist", () => {
    render(<ListSwitcher lists={mockLists} activeListId="l1" onSelectList={vi.fn()} />);
    fireEvent.click(screen.getByRole("combobox"));

    const starredGroup = screen.getByRole("group", { name: "Starred Lists" });
    expect(starredGroup).toBeInTheDocument();
    expect(starredGroup).toHaveTextContent("Groceries");

    const allGroup = screen.getByRole("group", { name: "All Lists" });
    expect(allGroup).toBeInTheDocument();
    expect(allGroup).toHaveTextContent("Work Tasks");
    expect(allGroup).toHaveTextContent("Personal");
  });

  it("renders chronologically without 'Starred Lists' group when no lists are starred", () => {
    const unstarredLists: List[] = [
      { id: "u1", name: "Alpha", starred: false, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z" },
      { id: "u2", name: "Beta", starred: false, createdAt: "2026-01-02T00:00:00.000Z", updatedAt: "2026-01-02T00:00:00.000Z" },
    ];
    render(<ListSwitcher lists={unstarredLists} activeListId="u1" onSelectList={vi.fn()} />);
    fireEvent.click(screen.getByRole("combobox"));

    expect(screen.queryByRole("group", { name: "Starred Lists" })).not.toBeInTheDocument();
    const options = screen.getAllByRole("option");
    expect(options[0]).toHaveTextContent("Alpha");
    expect(options[1]).toHaveTextContent("Beta");
  });

  it("calls onSelectList when an option is clicked and closes popup", () => {
    const onSelect = vi.fn();
    render(<ListSwitcher lists={mockLists} activeListId="l1" onSelectList={onSelect} />);
    fireEvent.click(screen.getByRole("combobox"));

    const option = screen.getByRole("option", { name: /Work Tasks/ });
    fireEvent.click(option);

    expect(onSelect).toHaveBeenCalledWith("l2");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("supports keyboard navigation (ArrowDown, ArrowUp, Enter, Escape)", () => {
    const onSelect = vi.fn();
    render(<ListSwitcher lists={mockLists} activeListId="l1" onSelectList={onSelect} />);
    const trigger = screen.getByRole("combobox");

    // Open via ArrowDown
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(screen.getByRole("listbox")).toBeInTheDocument();

    // Navigate to next option (Work Tasks)
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    // Select via Enter
    fireEvent.keyDown(trigger, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith("l2");
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    // Reopen and close via Escape
    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    fireEvent.keyDown(trigger, { key: "Escape" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("ignores interactions when disabled", () => {
    const onSelect = vi.fn();
    render(<ListSwitcher lists={mockLists} activeListId="l1" onSelectList={onSelect} disabled={true} />);
    const trigger = screen.getByRole("combobox");
    expect(trigger).toBeDisabled();

    fireEvent.click(trigger);
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();

    fireEvent.keyDown(trigger, { key: "ArrowDown" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();
  });
});
