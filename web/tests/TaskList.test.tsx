import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Task } from "../src/api/client";
import { TaskList } from "../src/components/TaskList";

const baseTask: Task = {
  id: "1",
  listId: "l1",
  title: "Buy milk",
  status: "open",
  priority: "medium",
  dueDate: null,
  starred: false,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  completedAt: null,
};

describe("TaskList", () => {
  it("shows the empty state when there are no tasks", () => {
    render(<TaskList tasks={[]} onToggle={vi.fn()} onUpdate={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText(/No tasks yet/)).toBeInTheDocument();
  });

  it("groups tasks into Open and Done sections", () => {
    const tasks: Task[] = [baseTask, { ...baseTask, id: "2", title: "Done thing", status: "done" }];
    render(<TaskList tasks={tasks} onToggle={vi.fn()} onUpdate={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText("Open (1)")).toBeInTheDocument();
    expect(screen.getByText("Done (1)")).toBeInTheDocument();
  });

  it("does not render a Done section when nothing is done", () => {
    render(<TaskList tasks={[baseTask]} onToggle={vi.fn()} onUpdate={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.queryByText(/^Done/)).not.toBeInTheDocument();
  });

  it("renders starred open tasks above unstarred open tasks regardless of input order", () => {
    const unstarredNewer: Task = {
      ...baseTask,
      id: "1",
      title: "Unstarred newer",
      starred: false,
      createdAt: "2026-01-02T00:00:00.000Z",
    };
    const starredOlder: Task = {
      ...baseTask,
      id: "2",
      title: "Starred older",
      starred: true,
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    render(
      <TaskList
        tasks={[unstarredNewer, starredOlder]}
        onToggle={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    const taskTitles = screen.getAllByRole("button").map((el) => el.textContent);
    const starredIndex = taskTitles.indexOf("Starred older");
    const unstarredIndex = taskTitles.indexOf("Unstarred newer");
    expect(starredIndex).toBeGreaterThanOrEqual(0);
    expect(unstarredIndex).toBeGreaterThanOrEqual(0);
    expect(starredIndex).toBeLessThan(unstarredIndex);
  });
});
