import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  completeTask,
  createTask,
  deleteCompletedTasks,
  deleteTask,
  getLists,
  listTasks,
  reopenTask,
  Task,
  updateList,
  updateTask,
  List,
} from "./api/client";
import { AddTaskInput } from "./components/AddTaskInput";
import { ErrorState } from "./components/ErrorState";
import { Filters, FilterBar } from "./components/FilterBar";
import { ListStarToggle } from "./components/ListStarToggle";
import { ListSwitcher } from "./components/ListSwitcher";
import { TaskList } from "./components/TaskList";

type LoadState = "loading" | "ready" | "error";

export default function App() {
  const [lists, setLists] = useState<List[]>([]);
  const [activeListId, setActiveListId] = useState<string | null>(null);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [filters, setFilters] = useState<Filters>({});
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [errorMessage, setErrorMessage] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [deletingListId, setDeletingListId] = useState<string | null>(null);

  const activeListIdRef = useRef<string | null>(activeListId);
  activeListIdRef.current = activeListId;
  const deletingListIdRef = useRef<string | null>(null);
  const loadTasksSeqRef = useRef(0);

  const loadLists = useCallback(async () => {
    setLoadState("loading");
    try {
      const res = await getLists();
      const items = res.items;
      setLists(items);
      const storedId = localStorage.getItem("tasklist:activeListId");
      let resolvedId: string | null = null;
      if (storedId && items.some((l) => l.id === storedId)) {
        resolvedId = storedId;
      } else if (items.length > 0) {
        resolvedId = items[0].id;
      }
      if (resolvedId) {
        localStorage.setItem("tasklist:activeListId", resolvedId);
        activeListIdRef.current = resolvedId;
        setActiveListId(resolvedId);
      }
      setLoadState("ready");
    } catch (err) {
      setErrorMessage(err instanceof ApiError ? err.message : "network error");
      setLoadState("error");
    }
  }, []);

  useEffect(() => {
    loadLists();
  }, [loadLists]);

  const loadTasks = useCallback(
    async (options?: { suppressFullPageError?: boolean }): Promise<"ok" | "stale" | "error"> => {
      const targetListId = activeListId;
      if (!targetListId) return "stale";
      const seq = ++loadTasksSeqRef.current;
      try {
        const today = new Date().toISOString().slice(0, 10);
        let items = await listTasks(targetListId, {
          status: filters.status,
          priority: filters.priority,
          dueBefore: filters.overdue ? today : undefined,
        });
        if (seq !== loadTasksSeqRef.current || activeListIdRef.current !== targetListId) {
          return "stale";
        }
        if (filters.dueToday) {
          items = items.filter((t) => t.dueDate === today);
        }
        setTasks(items);
        return "ok";
      } catch (err) {
        if (seq !== loadTasksSeqRef.current || activeListIdRef.current !== targetListId) {
          return "stale";
        }
        if (!options?.suppressFullPageError) {
          setErrorMessage(err instanceof ApiError ? err.message : "network error");
          setLoadState("error");
        }
        return "error";
      }
    },
    [activeListId, filters],
  );

  const loadTasksRef = useRef(loadTasks);
  loadTasksRef.current = loadTasks;

  useEffect(() => {
    if (activeListId) {
      loadTasks();
    }
  }, [activeListId, loadTasks]);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 2500);
  }

  function handleSelectList(id: string) {
    activeListIdRef.current = id;
    setActiveListId(id);
    localStorage.setItem("tasklist:activeListId", id);
  }

  async function handleToggleListStar(id: string, nextStarred: boolean) {
    const originalLists = lists;
    setLists((prev) => prev.map((l) => (l.id === id ? { ...l, starred: nextStarred } : l)));
    try {
      const updated = await updateList(id, { starred: nextStarred });
      setLists((prev) => prev.map((l) => (l.id === id ? updated : l)));
    } catch (err) {
      setLists(originalLists);
      showToast("Couldn't update list starred status");
    }
  }

  async function handleAdd(title: string) {
    if (!activeListId) return;
    const optimistic: Task = {
      id: `optimistic-${Date.now()}`,
      listId: activeListId,
      title,
      status: "open",
      priority: "medium",
      dueDate: null,
      starred: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      completedAt: null,
    };
    setTasks((prev) => [optimistic, ...prev]);
    try {
      const created = await createTask(activeListId, { title });
      setTasks((prev) => prev.map((t) => (t.id === optimistic.id ? created : t)));
    } catch (err) {
      setTasks((prev) => prev.filter((t) => t.id !== optimistic.id));
      showToast(err instanceof ApiError ? err.message : "Couldn't add task");
    }
  }

  async function handleToggle(task: Task) {
    const wasDone = task.status === "done";
    setTasks((prev) => prev.map((t) => (t.id === task.id ? { ...t, status: wasDone ? "open" : "done" } : t)));
    try {
      const updated = wasDone ? await reopenTask(task.id) : await completeTask(task.id);
      setTasks((prev) => prev.map((t) => (t.id === task.id ? updated : t)));
    } catch (err) {
      await loadTasks();
      showToast(err instanceof ApiError ? err.message : "Couldn't update task");
    }
  }

  async function handleUpdate(
    id: string,
    patch: Partial<Pick<Task, "title" | "priority" | "dueDate" | "starred">>,
  ) {
    const original = tasks.find((t) => t.id === id);
    if (!original) return;
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, ...patch } : t)));
    try {
      const updated = await updateTask(id, patch);
      setTasks((prev) => prev.map((t) => (t.id === id ? updated : t)));
    } catch (err) {
      setTasks((prev) => prev.map((t) => (t.id === id ? original : t)));
      showToast(err instanceof ApiError ? err.message : "Couldn't save changes");
    }
  }

  async function handleDelete(id: string) {
    const prevTasks = tasks;
    setTasks((prev) => prev.filter((t) => t.id !== id));
    try {
      await deleteTask(id);
    } catch (err) {
      setTasks(prevTasks);
      showToast(err instanceof ApiError ? err.message : "Couldn't delete task");
    }
  }

  async function handleDeleteCompleted() {
    const targetListId = activeListIdRef.current;
    if (!targetListId || deletingListIdRef.current === targetListId) return;
    deletingListIdRef.current = targetListId;
    setDeletingListId(targetListId);
    try {
      const { deletedCount } = await deleteCompletedTasks(targetListId);
      if (activeListIdRef.current !== targetListId) return;
      const result = await loadTasksRef.current({ suppressFullPageError: true });
      if (activeListIdRef.current !== targetListId) return;
      const baseMsg =
        deletedCount === 0
          ? "No completed tasks to delete"
          : deletedCount === 1
            ? "Deleted 1 completed task"
            : `Deleted ${deletedCount} completed tasks`;
      if (result === "error") {
        setTasks((prev) => prev.filter((t) => t.status !== "done"));
        showToast(`${baseMsg}, but couldn't refresh the list`);
      } else {
        showToast(baseMsg);
      }
    } catch (err) {
      if (activeListIdRef.current !== targetListId) return;
      if (err instanceof ApiError && err.code === "not_found") {
        await loadLists();
        showToast(err.message);
      } else {
        showToast(err instanceof ApiError ? err.message : "Couldn't delete completed tasks");
      }
    } finally {
      if (deletingListIdRef.current === targetListId) {
        deletingListIdRef.current = null;
      }
      setDeletingListId((curr) => (curr === targetListId ? null : curr));
    }
  }

  const activeList = lists.find((l) => l.id === activeListId);
  const isDeletingCompleted = activeListId !== null && deletingListId === activeListId;
  const isFiltered = Boolean(filters.priority || filters.overdue || filters.dueToday);

  return (
    <main className="app">
      {loadState === "error" ? (
        <ErrorState message={errorMessage} onRetry={loadLists} />
      ) : (
        <>
          <header className="app-header">
            <ListSwitcher lists={lists} activeListId={activeListId} onSelectList={handleSelectList} />
            {activeList && <ListStarToggle list={activeList} onToggle={handleToggleListStar} />}
          </header>
          <AddTaskInput onAdd={handleAdd} />
          <FilterBar filters={filters} onChange={setFilters} />
          <TaskList
            key={activeListId ?? "none"}
            tasks={tasks}
            onToggle={handleToggle}
            onUpdate={handleUpdate}
            onDelete={handleDelete}
            onDeleteCompleted={handleDeleteCompleted}
            isDeletingCompleted={isDeletingCompleted}
            isFiltered={isFiltered}
          />
        </>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </main>
  );
}
