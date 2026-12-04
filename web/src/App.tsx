import { useCallback, useEffect, useState } from "react";
import {
  ApiError,
  completeTask,
  createTask,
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
  const [listsLoading, setListsLoading] = useState<boolean>(true);

  const [tasks, setTasks] = useState<Task[]>([]);
  const [filters, setFilters] = useState<Filters>({});
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [errorMessage, setErrorMessage] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 2500);
  }

  const fetchLists = useCallback(async () => {
    setListsLoading(true);
    try {
      const data = await getLists();
      const items = data.items ?? [];
      setLists(items);

      const storedId = localStorage.getItem("tasklist:activeListId");
      let targetId: string | null = null;
      if (storedId && items.some((l) => l.id === storedId)) {
        targetId = storedId;
      } else if (items.length > 0) {
        targetId = items[0].id;
        localStorage.setItem("tasklist:activeListId", targetId);
      } else {
        targetId = null;
      }

      setActiveListId(targetId);
      setListsLoading(false);
      return { items, targetId };
    } catch (err) {
      setListsLoading(false);
      setErrorMessage(err instanceof ApiError ? err.message : "network error");
      setLoadState("error");
      return null;
    }
  }, []);

  const fetchTasks = useCallback(
    async (currentListId: string | null) => {
      if (!currentListId) {
        setTasks([]);
        setLoadState("ready");
        return;
      }
      setLoadState("loading");
      try {
        const today = new Date().toISOString().slice(0, 10);
        let items = await listTasks(currentListId, {
          status: filters.status,
          priority: filters.priority,
          dueBefore: filters.overdue ? today : undefined,
        });
        if (filters.dueToday) {
          items = items.filter((t) => t.dueDate === today);
        }
        setTasks(items);
        setLoadState("ready");
      } catch (err) {
        setErrorMessage(err instanceof ApiError ? err.message : "network error");
        setLoadState("error");
      }
    },
    [filters],
  );

  useEffect(() => {
    fetchLists();
  }, [fetchLists]);

  useEffect(() => {
    if (activeListId) {
      fetchTasks(activeListId);
    }
  }, [activeListId, fetchTasks]);

  const handleRetry = async () => {
    const result = await fetchLists();
    if (result && result.targetId) {
      await fetchTasks(result.targetId);
    }
  };

  const handleSelectList = (id: string) => {
    setActiveListId(id);
    localStorage.setItem("tasklist:activeListId", id);
  };

  const handleStarToggle = async (id: string, nextStarred: boolean) => {
    const prevLists = lists;
    // Optimistic update (<100ms)
    setLists((prev) => prev.map((l) => (l.id === id ? { ...l, starred: nextStarred } : l)));
    try {
      const updated = await updateList(id, { starred: nextStarred });
      setLists((prev) => prev.map((l) => (l.id === id ? updated : l)));
    } catch (err) {
      setLists(prevLists);
      showToast("Couldn't update list starred status");
    }
  };

  async function handleAdd(title: string) {
    if (!activeListId) return;
    const optimistic: Task = {
      id: `optimistic-${Date.now()}`,
      listId: activeListId,
      title,
      status: "open",
      priority: "medium",
      dueDate: null,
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
      if (activeListId) {
        await fetchTasks(activeListId);
      }
      showToast(err instanceof ApiError ? err.message : "Couldn't update task");
    }
  }

  async function handleUpdate(id: string, patch: Partial<Pick<Task, "title" | "priority" | "dueDate">>) {
    try {
      const updated = await updateTask(id, patch);
      setTasks((prev) => prev.map((t) => (t.id === id ? updated : t)));
    } catch (err) {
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

  const activeList = lists.find((l) => l.id === activeListId);

  return (
    <main className="app">
      <header className="app-header">
        <ListSwitcher
          lists={lists}
          activeListId={activeListId}
          onSelectList={handleSelectList}
          disabled={listsLoading}
        />
        {activeList && (
          <ListStarToggle
            list={activeList}
            onToggle={handleStarToggle}
            disabled={listsLoading}
          />
        )}
      </header>
      <AddTaskInput onAdd={handleAdd} />
      <FilterBar filters={filters} onChange={setFilters} />
      {loadState === "error" && <ErrorState message={errorMessage} onRetry={handleRetry} />}
      {loadState !== "error" && (
        <TaskList tasks={tasks} onToggle={handleToggle} onUpdate={handleUpdate} onDelete={handleDelete} />
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </main>
  );
}
