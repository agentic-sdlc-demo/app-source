import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

const doneTask: Task = {
  ...baseTask,
  id: "2",
  title: "Done thing",
  status: "done",
  completedAt: "2026-01-02T00:00:00.000Z",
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

  it("renders starred open tasks above unstarred open tasks", () => {
    const unstarred: Task = {
      ...baseTask,
      id: "u1",
      title: "Unstarred Open Task",
      starred: false,
      createdAt: "2026-01-02T00:00:00.000Z",
    };
    const starred: Task = {
      ...baseTask,
      id: "s1",
      title: "Starred Open Task",
      starred: true,
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    render(<TaskList tasks={[unstarred, starred]} onToggle={vi.fn()} onUpdate={vi.fn()} onDelete={vi.fn()} />);
    const listItems = screen.getByRole("heading", { name: /^Open/ }).parentElement!.querySelectorAll("li");
    expect(listItems[0]).toHaveTextContent("Starred Open Task");
    expect(listItems[1]).toHaveTextContent("Unstarred Open Task");
  });

  it("renders starred done tasks above unstarred done tasks", () => {
    const unstarred: Task = {
      ...baseTask,
      id: "du1",
      title: "Unstarred Done Task",
      status: "done",
      starred: false,
      completedAt: "2026-01-02T00:00:00.000Z",
    };
    const starred: Task = {
      ...baseTask,
      id: "ds1",
      title: "Starred Done Task",
      status: "done",
      starred: true,
      completedAt: "2026-01-01T00:00:00.000Z",
    };
    render(<TaskList tasks={[unstarred, starred]} onToggle={vi.fn()} onUpdate={vi.fn()} onDelete={vi.fn()} />);
    const details = screen.getByText(/^Done/).closest("details");
    const listItems = details!.querySelectorAll("li");
    expect(listItems[0]).toHaveTextContent("Starred Done Task");
    expect(listItems[1]).toHaveTextContent("Unstarred Done Task");
  });
});

describe("TaskList bulk delete completed", () => {
  it("hides Delete all completed when no tasks are done or onDeleteCompleted is omitted", () => {
    const { rerender } = render(
      <TaskList
        tasks={[baseTask]}
        onToggle={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onDeleteCompleted={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "Delete all completed" })).not.toBeInTheDocument();

    rerender(<TaskList tasks={[baseTask, doneTask]} onToggle={vi.fn()} onUpdate={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Delete all completed" })).not.toBeInTheDocument();
  });

  it("renders Delete all completed outside summary/details in done-actions and does not steal focus on mount", () => {
    render(
      <TaskList
        tasks={[baseTask, doneTask]}
        onToggle={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onDeleteCompleted={vi.fn()}
      />,
    );
    const btn = screen.getByRole("button", { name: "Delete all completed" });
    expect(btn).toBeInTheDocument();
    expect(btn.closest("summary")).toBeNull();
    expect(btn.closest("details")).toBeNull();
    expect(btn.closest(".done-actions")).not.toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("replaces trigger with unfiltered confirmation copy, focuses Cancel, and preserves details state", () => {
    const onDeleteCompleted = vi.fn();
    render(
      <TaskList
        tasks={[baseTask, doneTask]}
        onToggle={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onDeleteCompleted={onDeleteCompleted}
      />,
    );
    const details = screen.getByText("Done (1)").closest("details") as HTMLDetailsElement;
    expect(details.open).toBe(false);

    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));

    expect(screen.queryByRole("button", { name: "Delete all completed" })).not.toBeInTheDocument();
    expect(
      screen.getByText(
        "Permanently delete all completed tasks in this list (including starred completed tasks)? This cannot be undone.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(details.open).toBe(false);
    expect(onDeleteCompleted).not.toHaveBeenCalled();
  });

  it("shows filter-aware confirmation copy when isFiltered is true", () => {
    render(
      <TaskList
        tasks={[baseTask, doneTask]}
        onToggle={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onDeleteCompleted={vi.fn()}
        isFiltered={true}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));
    expect(
      screen.getByText(
        "Permanently delete ALL completed tasks in this list (including starred completed tasks and completed tasks hidden by active filters)? This cannot be undone.",
      ),
    ).toBeInTheDocument();
  });

  it("closes confirmation and restores focus to Delete all completed on Cancel and Escape", () => {
    const onDeleteCompleted = vi.fn();
    render(
      <TaskList
        tasks={[baseTask, doneTask]}
        onToggle={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onDeleteCompleted={onDeleteCompleted}
      />,
    );

    // Cancel click
    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Delete all completed" })).toHaveFocus();
    expect(onDeleteCompleted).not.toHaveBeenCalled();

    // Escape key
    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));
    fireEvent.keyDown(screen.getByRole("button", { name: "Cancel" }), { key: "Escape" });
    expect(screen.getByRole("button", { name: "Delete all completed" })).toHaveFocus();
    expect(onDeleteCompleted).not.toHaveBeenCalled();
  });

  it("calls onDeleteCompleted once on confirm, guards synchronous double-clicks, and resets without stealing focus", async () => {
    let resolveDelete: () => void = () => {};
    const onDeleteCompleted = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveDelete = resolve;
        }),
    );

    render(
      <TaskList
        tasks={[baseTask, doneTask]}
        onToggle={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onDeleteCompleted={onDeleteCompleted}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));
    const confirmBtn = screen.getByRole("button", { name: "Yes, delete all" });
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);
    expect(onDeleteCompleted).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveDelete();
    });

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Delete all completed" })).toBeInTheDocument();
    });
    expect(screen.getByRole("button", { name: "Delete all completed" })).not.toHaveFocus();
  });

  it("resets confirmation state when done tasks become empty", () => {
    const onDeleteCompleted = vi.fn();
    const { rerender } = render(
      <TaskList
        tasks={[baseTask, doneTask]}
        onToggle={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onDeleteCompleted={onDeleteCompleted}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));
    expect(screen.getByRole("button", { name: "Yes, delete all" })).toBeInTheDocument();

    rerender(
      <TaskList
        tasks={[baseTask]}
        onToggle={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onDeleteCompleted={onDeleteCompleted}
      />,
    );
    expect(screen.queryByRole("button", { name: "Yes, delete all" })).not.toBeInTheDocument();

    // If a done task reappears later, trigger button is shown (not stale confirmation)
    rerender(
      <TaskList
        tasks={[baseTask, doneTask]}
        onToggle={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onDeleteCompleted={onDeleteCompleted}
      />,
    );
    expect(screen.getByRole("button", { name: "Delete all completed" })).toBeInTheDocument();
  });

  it("disables mounted buttons and suppresses Escape when isDeletingCompleted is true", () => {
    const { rerender } = render(
      <TaskList
        tasks={[baseTask, doneTask]}
        onToggle={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onDeleteCompleted={vi.fn()}
        isDeletingCompleted={true}
      />,
    );
    expect(screen.getByRole("button", { name: "Delete all completed" })).toBeDisabled();

    rerender(
      <TaskList
        tasks={[baseTask, doneTask]}
        onToggle={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onDeleteCompleted={vi.fn()}
        isDeletingCompleted={false}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete all completed" }));

    rerender(
      <TaskList
        tasks={[baseTask, doneTask]}
        onToggle={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onDeleteCompleted={vi.fn()}
        isDeletingCompleted={true}
      />,
    );
    expect(screen.getByRole("button", { name: "Yes, delete all" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();

    fireEvent.keyDown(screen.getByRole("group", { name: "Confirm delete all completed tasks" }), {
      key: "Escape",
    });
    expect(screen.getByRole("button", { name: "Yes, delete all" })).toBeInTheDocument();
  });

  it("keyboard interactions on bulk-delete controls do not toggle details disclosure", () => {
    render(
      <TaskList
        tasks={[baseTask, doneTask]}
        onToggle={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
        onDeleteCompleted={vi.fn()}
      />,
    );
    const details = screen.getByText("Done (1)").closest("details") as HTMLDetailsElement;
    details.open = true;

    const trigger = screen.getByRole("button", { name: "Delete all completed" });
    fireEvent.keyDown(trigger, { key: "Tab" });
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.keyDown(trigger, { key: " " });
    fireEvent.click(trigger);

    const cancelBtn = screen.getByRole("button", { name: "Cancel" });
    fireEvent.keyDown(cancelBtn, { key: "Tab" });
    fireEvent.keyDown(cancelBtn, { key: "Escape" });

    expect(details.open).toBe(true);
  });
});
