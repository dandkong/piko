import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { createUuidV4 } from "../../utils/uuid";
import type {
  AssistantTask,
  AssistantTaskCommand,
  AssistantTaskDetail,
} from "../../../../../shared/tasks";
import { loadTask, loadTasks, sendCommand } from "./api";
import { ApiError, errorMessage } from "../../api/errors";
import { useTranslation } from "../../i18n";

type Command = AssistantTaskCommand extends infer T
  ? T extends AssistantTaskCommand
    ? Omit<T, "requestId">
    : never
  : never;

/** Task-page query and command state; request identities survive uncertain retries. */
export function useTasks(onToast: (message: string) => void, visible = true) {
  const { t } = useTranslation();
  const [tasks, setTasks] = useState<AssistantTask[]>([]);
  const [hasLoadedTasks, setHasLoadedTasks] = useState(false);
  const [selected, setSelected] = useState<string>();
  const [detail, setDetail] = useState<AssistantTaskDetail>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deletingId, setDeletingId] = useState<string>();
  const deleting = useRef<string | undefined>(undefined);
  const pendingDelete = useRef<{ id: string; requestId: string } | undefined>(undefined);
  const [refresh, setRefresh] = useState(0);
  const [openSections, setOpenSections] = useState({
    active: true,
    archived: false,
  });
  const mounted = useRef(true);
  const sending = useRef(false);
  const pending = useRef<
    { signature: string; command: AssistantTaskCommand } | undefined
  >(undefined);
  const selection = useRef(selected);
  const generation = useRef(0);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (!visible) return;
    const listener = AppState.addEventListener("change", (value) => {
      if (value === "active") setRefresh((count) => count + 1);
    });
    return () => listener.remove();
  }, [visible]);
  useEffect(() => {
    if (!visible) return;
    const request = ++generation.current;
    const controller = new AbortController();
    const id = selected;
    const valid = () => mounted.current && generation.current === request;
    setLoading(true);
    // A list failure must not discard a successful detail refresh, or vice versa.
    void (async () => {
      const [listResult, detailResult] = await Promise.allSettled([
        loadTasks(controller.signal),
        id ? loadTask(id, controller.signal) : Promise.resolve(undefined),
      ]);
      if (!valid()) return;
      if (listResult.status === "fulfilled") {
        setTasks(listResult.value.tasks);
        setHasLoadedTasks(true);
      }
      if (detailResult.status === "fulfilled") {
        if (id) setDetail(detailResult.value);
      } else if (detailResult.reason instanceof ApiError && detailResult.reason.status === 404 && id) {
        selection.current = undefined;
        setSelected(undefined);
        setDetail(undefined);
        setTasks((items) => items.filter((item) => item.id !== id));
      }
      const failure = listResult.status === "rejected" ? listResult.reason
        : detailResult.status === "rejected" && !(detailResult.reason instanceof ApiError && detailResult.reason.status === 404)
          ? detailResult.reason : undefined;
      setError(failure ? errorMessage(failure, t("tasks.loadFailed"), t) : "");
      setLoading(false);
    })();
    return () => { generation.current++; controller.abort(); };
  }, [visible, selected, refresh, t]);

  const openTask = (id?: string) => {
    if (selection.current === id) return;
    generation.current++;
    selection.current = id;
    setSelected(id);
    setDetail(undefined);
    setError("");
    setLoading(Boolean(id));
  };
  const send = async (body: Command) => {
    if (sending.current) return false;
    sending.current = true;
    // Invalidate any snapshot started before the mutation.
    generation.current++;
    setBusy(true);
    const signature = JSON.stringify(body);
    if (pending.current?.signature !== signature)
      pending.current = {
        signature,
        command: { ...body, requestId: createUuidV4() } as AssistantTaskCommand,
      };
    try {
      await sendCommand(pending.current.command);
      if (!mounted.current) return true;
      // A refresh may have started while the command was in flight.
      generation.current++;
      pending.current = undefined;
      setRefresh((count) => count + 1);
      return true;
    } catch (failure) {
      if (mounted.current) {
        const message = errorMessage(failure, t("tasks.operationUnconfirmed"), t);
        onToast(message);
        setRefresh((count) => count + 1);
      }
      return false;
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const toggleArchive = (entry: AssistantTask) =>
    send({
      action: "status",
      id: entry.id,
      status: entry.status === "archived" ? "active" : "archived",
    });
  const runTask = (entry: AssistantTask) =>
    send({ action: "run", id: entry.id });
  const deleteTask = async (entry: AssistantTask) => {
    if (deleting.current) return;
    deleting.current = entry.id;
    setDeletingId(entry.id);
    if (pendingDelete.current?.id !== entry.id)
      pendingDelete.current = { id: entry.id, requestId: createUuidV4() };
    generation.current++;
    if (selection.current === entry.id) openTask();
    try {
      await sendCommand({ action: "delete", ...pendingDelete.current });
      pendingDelete.current = undefined;
      if (mounted.current) {
        generation.current++;
        setTasks((items) => items.filter((item) => item.id !== entry.id));
      }
    } catch (failure) {
      if (mounted.current) {
        generation.current++;
        onToast(errorMessage(failure, t("tasks.operationUnconfirmed"), t));
      }
    } finally {
      deleting.current = undefined;
      if (mounted.current) {
        setDeletingId(undefined);
        setRefresh((count) => count + 1);
      }
    }
  };
  const toggleSection = (section: "active" | "archived") => {
    setOpenSections((value) => ({ ...value, [section]: !value[section] }));
  };

  return {
    tasks,
    hasLoadedTasks,
    selected,
    detail,
    loading,
    busy,
    error,
    openSections,
    openTask,
    toggleArchive,
    runTask,
    deleteTask,
    deletingId,
    reload: () => setRefresh(count => count + 1),
    toggleSection,
  };
}
