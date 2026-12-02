import { useCallback, useEffect, useRef, useState } from "react";
import type {
  SideChat,
  GenerateSideChatTitle,
} from "../../../../../shared/side-chats";
import { apiFetch, readJson } from "../../api/client";
import { errorMessage } from "../../api/errors";
import { createUuidV4 } from "../../utils/uuid";
import { useTranslation } from "../../i18n";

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
  const creation = useRef<string | undefined>(undefined);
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
  const sync = useCallback(() => {
    if (refreshTimer.current !== undefined) return;
    refreshTimer.current = setTimeout(() => {
      refreshTimer.current = undefined;
      if (mounted.current && !locked.current) void refresh(true);
    }, 60);
  }, [refresh]);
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
    busy,
    loading,
    error,
    refresh,
    sync,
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
