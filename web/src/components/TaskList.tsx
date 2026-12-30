import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { Task } from "../api/client";
import { EmptyState } from "./EmptyState";
import { TaskRow } from "./TaskRow";

interface Props {
  tasks: Task[];
  onToggle: (task: Task) => void;
  onUpdate: (id: string, patch: Partial<Pick<Task, "title" | "priority" | "dueDate" | "starred">>) => void;
  onDelete: (id: string) => void;
  onDeleteCompleted?: () => Promise<void> | void;
  isDeletingCompleted?: boolean;
  isFiltered?: boolean;
}

export function TaskList({
  tasks,
  onToggle,
  onUpdate,
  onDelete,
  onDeleteCompleted,
  isDeletingCompleted,
  isFiltered,
}: Props) {
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const triggerBtnRef = useRef<HTMLButtonElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const restoreTriggerFocusRef = useRef(false);
  const inFlightRef = useRef(false);

  const open = tasks
    .filter((t) => t.status === "open")
    .sort((a, b) => (b.starred ? 1 : 0) - (a.starred ? 1 : 0) || (b.createdAt || "").localeCompare(a.createdAt || ""));
  const done = tasks
    .filter((t) => t.status === "done")
    .sort((a, b) => (b.starred ? 1 : 0) - (a.starred ? 1 : 0) || (b.completedAt || "").localeCompare(a.completedAt || ""));

  useEffect(() => {
    if (done.length === 0 && confirmingDelete) {
      restoreTriggerFocusRef.current = false;
      setConfirmingDelete(false);
    }
  }, [done.length, confirmingDelete]);

  useEffect(() => {
    if (confirmingDelete) {
      cancelBtnRef.current?.focus();
    } else if (restoreTriggerFocusRef.current) {
      restoreTriggerFocusRef.current = false;
      triggerBtnRef.current?.focus();
    }
  }, [confirmingDelete]);

  if (tasks.length === 0) return <EmptyState />;

  const confirmationCopy = isFiltered
    ? "Permanently delete ALL completed tasks in this list (including starred completed tasks and completed tasks hidden by active filters)? This cannot be undone."
    : "Permanently delete all completed tasks in this list (including starred completed tasks)? This cannot be undone.";

  function handleCancelDelete() {
    restoreTriggerFocusRef.current = true;
    setConfirmingDelete(false);
  }

  async function handleConfirmDelete() {
    if (!onDeleteCompleted || isDeletingCompleted || inFlightRef.current) return;
    inFlightRef.current = true;
    restoreTriggerFocusRef.current = false;
    try {
      await onDeleteCompleted();
    } finally {
      inFlightRef.current = false;
      setConfirmingDelete(false);
    }
  }

  function handleActionsKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape" && confirmingDelete && !isDeletingCompleted && !inFlightRef.current) {
      e.preventDefault();
      handleCancelDelete();
    }
  }

  return (
    <div className="task-groups">
      <section>
        <h2>Open ({open.length})</h2>
        <ul>
          {open.map((t) => (
            <TaskRow key={t.id} task={t} onToggle={onToggle} onUpdate={onUpdate} onDelete={onDelete} />
          ))}
        </ul>
      </section>
      {done.length > 0 && (
        <section className="done-section">
          <details>
            <summary>Done ({done.length})</summary>
            <ul>
              {done.map((t) => (
                <TaskRow key={t.id} task={t} onToggle={onToggle} onUpdate={onUpdate} onDelete={onDelete} />
              ))}
            </ul>
          </details>
          {onDeleteCompleted && (
            <div className="done-actions" onKeyDown={handleActionsKeyDown}>
              {confirmingDelete ? (
                <div
                  className="confirm-delete done-confirm"
                  role="group"
                  aria-label="Confirm delete all completed tasks"
                >
                  <p className="done-confirm-message">{confirmationCopy}</p>
                  <div className="done-confirm-buttons">
                    <button
                      type="button"
                      className="delete-btn"
                      disabled={Boolean(isDeletingCompleted)}
                      onClick={handleConfirmDelete}
                    >
                      Yes, delete all
                    </button>
                    <button
                      ref={cancelBtnRef}
                      type="button"
                      disabled={Boolean(isDeletingCompleted)}
                      onClick={handleCancelDelete}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  ref={triggerBtnRef}
                  type="button"
                  className="delete-btn"
                  disabled={Boolean(isDeletingCompleted)}
                  onClick={() => setConfirmingDelete(true)}
                >
                  Delete all completed
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
