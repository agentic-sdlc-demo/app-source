import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Task } from "../src/api/client";
import { TaskRow } from "../src/components/TaskRow";

const baseTask: Task = {
  id: "task-1",
  listId: "list-1",
  title: "Test Task",
  status: "open",
  priority: "medium",
  dueDate: null,
  starred: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  completedAt: null,
};

describe("TaskRow", () => {
  it("renders outline star button with accessible label 'Star <task title>' for unstarred task", () => {
    const onUpdate = vi.fn();
    render(<TaskRow task={baseTask} onToggle={vi.fn()} onUpdate={onUpdate} onDelete={vi.fn()} />);
    const starBtn = screen.getByRole("button", { name: "Star Test Task" });
    expect(starBtn).toBeInTheDocument();
    expect(starBtn.textContent).toBe("☆");

    fireEvent.click(starBtn);
    expect(onUpdate).toHaveBeenCalledWith("task-1", { starred: true });
  });

  it("renders filled star button with accessible label 'Unstar <task title>' for starred task", () => {
    const onUpdate = vi.fn();
    const starredTask = { ...baseTask, starred: true };
    render(<TaskRow task={starredTask} onToggle={vi.fn()} onUpdate={onUpdate} onDelete={vi.fn()} />);
    const unstarBtn = screen.getByRole("button", { name: "Unstar Test Task" });
    expect(unstarBtn).toBeInTheDocument();
    expect(unstarBtn.textContent).toBe("★");

    fireEvent.click(unstarBtn);
    expect(onUpdate).toHaveBeenCalledWith("task-1", { starred: false });
  });

  it("does not render star button for completed task", () => {
    const doneTask = { ...baseTask, status: "done" as const, starred: false };
    render(<TaskRow task={doneTask} onToggle={vi.fn()} onUpdate={onUpdateTaskStub} onDelete={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /star/i })).not.toBeInTheDocument();
  });
});

function onUpdateTaskStub() {}
