import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, Platform } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type {
  SideChat,
  GenerateSideChatTitle,
} from "../../../../../shared/side-chats";
import { API_URL, apiFetch, readJson } from "../../api/client";
import { errorMessage } from "../../api/errors";
import { createUuidV4 } from "../../utils/uuid";
import { useTranslation } from "../../i18n";

type SeenReplies = Record<string, string>;

function inForeground() {
  return Platform.OS === "web" ? document.visibilityState === "visible" : AppState.currentState === "active";
}

async function request<T>(path: string, value?: unknown, method = value === undefined ? "GET" : "POST", timeoutMs = 10000): Promise<T> {
    const response = await apiFetch(path, {
        method,
        timeoutMs,
        ...(value !== undefined && {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(value),
        }),
      });
    if (response.status === 204) return undefined as T;
    return readJson<T>(response);
}
export function useSideChats() {
  const { t } = useTranslation();
  const [items, setItems] = useState<SideChat[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const locked = useRef(false);
  const version = useRef(0);
  const mounted = useRef(true);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const liveBeforeBaseline = useRef(new Map<string, string>());
  const creation = useRef<string | undefined>(undefined);
  const [foreground, setForeground] = useState(inForeground);
  const [seen, setSeen] = useState<SeenReplies | null>();
  const seenRef = useRef<SeenReplies | null>(undefined);
  const writes = useRef(Promise.resolve());
  const seenKey = `piko.side-chat-replies.v1:${API_URL}`;
  useEffect(() => {
    let active = true;
    void writes.current.then(() => AsyncStorage.getItem(seenKey)).then(value => {
      if (!active) return;
      const stored: unknown = value ? JSON.parse(value) : null;
      const records = stored && typeof stored === "object" && !Array.isArray(stored)
        ? Object.fromEntries(Object.entries(stored).filter(([, id]) => typeof id === "string" && /^[1-9]\d*$/.test(id)))
        : null;
      seenRef.current = records;
      setSeen(records);
    }).catch(() => { if (active) { seenRef.current = null; setSeen(null); } });
    return () => { active = false; };
  }, [seenKey]);
  const saveSeen = useCallback((value: SeenReplies) => {
    seenRef.current = value;
    setSeen(value);
    writes.current = writes.current.then(() => AsyncStorage.setItem(seenKey, JSON.stringify(value))).catch(() => {});
  }, [seenKey]);
  const markSeen = useCallback((id: string, replyId: string) => {
    const current = seenRef.current;
    if (!current || !inForeground() || Number(current[id] ?? 0) >= Number(replyId)) return;
    saveSeen({ ...current, [id]: replyId });
  }, [saveSeen]);
  const [hasReplyProjection, setHasReplyProjection] = useState(false);
  useEffect(() => {
    if (seen !== null || !hasReplyProjection) return;
    saveSeen(Object.fromEntries(items.flatMap(item => {
      const live = liveBeforeBaseline.current.get(item.id);
      return item.latestReplyId && (!live || BigInt(item.latestReplyId) < BigInt(live)) ? [[item.id, item.latestReplyId]] : [];
    })));
    liveBeforeBaseline.current.clear();
  }, [hasReplyProjection, items, saveSeen, seen]);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(refreshTimer.current);
      refreshTimer.current = undefined;
      version.current++;
    };
  }, []);
  const refresh = useCallback(async (silent = false) => {
    const current = ++version.current;
    if (!silent) setLoading(true);
    try {
      const value = await request<SideChat[]>("/api/side-chats");
      if (mounted.current && current === version.current) {
        setItems(value);
        if (value.length > 0 && value.every(item => item.latestReplyId !== undefined)) setHasReplyProjection(true);
        setError("");
      }
    } catch (cause) {
      if (!silent && mounted.current && current === version.current)
        setError(errorMessage(cause, t("side.loadFailed"), t));
    } finally {
      if (mounted.current && current === version.current) setLoading(false);
    }
  }, [t]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    const update = () => setForeground(inForeground());
    if (Platform.OS === "web") {
      document.addEventListener("visibilitychange", update);
      return () => document.removeEventListener("visibilitychange", update);
    }
    const listener = AppState.addEventListener("change", update);
    return () => listener.remove();
  }, []);
  const sync = useCallback(() => {
    if (refreshTimer.current !== undefined) return;
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = undefined;
      if (mounted.current && !locked.current) void refresh(true);
    }, 60);
  }, [refresh]);
  const noteReply = useCallback((id: string, replyId: string) => {
    if (!seenRef.current) liveBeforeBaseline.current.set(id, replyId);
    ++version.current;
    setItems(current => current.map(item => item.id === id &&
      (!item.latestReplyId || BigInt(item.latestReplyId) < BigInt(replyId)) ? { ...item, latestReplyId: replyId } : item));
    sync();
  }, [sync]);
  const mutate = async <T extends SideChat | { deletedId: string }>(operation: () => Promise<T>): Promise<T | undefined> => {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setLoading(false);
    version.current++;
    try {
      const value = await operation();
      version.current++;
      if (mounted.current) {
        setLoading(false);
        if ("deletedId" in value) {
          setItems(current => current.filter(item => item.id !== value.deletedId));
          const current = seenRef.current;
          if (current && Object.hasOwn(current, value.deletedId)) {
            const { [value.deletedId]: _removed, ...remaining } = current;
            saveSeen(remaining);
          }
        }
        else {
          const chat = value as SideChat;
          setItems(current => [chat, ...current.filter(item => item.id !== chat.id)].sort((a, b) => b.createdAt - a.createdAt));
        }
      }
      return value;
    } finally {
      locked.current = false;
      if (mounted.current) { setBusy(false); sync(); }
    }
  };
  const applyTitle = useCallback((result: SideChat) => {
    if (!mounted.current) return;
    // Invalidate list reads started before the title was saved.
    version.current++;
    setLoading(false);
    setItems(current => current.map(item => item.id === result.id ? { ...item, title: result.title } : item));
    sync();
  }, [sync]);
  const rename = useCallback(async (id: string, title: string) => {
    applyTitle(await request<SideChat>(`/api/side-chats/${encodeURIComponent(id)}`, { title }, "PATCH"));
  }, [applyTitle]);
  const generateTitle = useCallback(async (id: string, requestIds?: readonly string[], onlyIfEmpty = false) => {
    const input: GenerateSideChatTitle = {
      ...(requestIds?.length ? { requestIds: [...requestIds] } : {}),
      ...(onlyIfEmpty ? { onlyIfEmpty: true } : {}),
    };
    const result = await request<SideChat>(
      `/api/side-chats/${encodeURIComponent(id)}/title/generate`,
      input,
      "POST",
      60000,
    );
    applyTitle(result);
    return result;
  }, [applyTitle]);
  return {
    items,
    foreground,
    seenReady: !!seen,
    markSeen,
    unreadIds: new Set(items.filter(item => seen && item.latestReplyId && Number(item.latestReplyId) > Number(seen[item.id] ?? 0)).map(item => item.id)),
    busy,
    loading,
    error,
    refresh,
    sync,
    noteReply,
    create: () =>
      mutate(async () => {
        const requestId = creation.current ?? createUuidV4();
        creation.current = requestId;
        const result = await request<SideChat>("/api/side-chats", { requestId });
        creation.current = undefined;
        return result;
      }),
    remove: (id: string) => mutate(async () => {
      await request<void>(`/api/side-chats/${encodeURIComponent(id)}`, undefined, "DELETE", 120000);
      return { deletedId: id };
    }),
    rename,
    generateTitle,
  };
}
