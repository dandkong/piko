import { useCallback, useEffect, useRef, useState } from "react";
import type { MemoryDocument, MemoryWrite } from "../../../../../shared/memory";
import { apiFetch, readJson } from "../../api/client";
import { ApiError } from "../../api/errors";
import { useTranslation } from "../../i18n";

/** Keep drafts above the tab content. A refresh must never implicitly replace a draft. */
export function useMemoryEditor(path?: string) {
  const { t } = useTranslation();
  const [original, setOriginal] = useState<MemoryDocument>();
  const [content, setContent] = useState("");
  const [failure, setFailure] = useState<"load" | "conflict" | "save" | "large">();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmReload, setConfirmReload] = useState(false);
  const pending = useRef<AbortController | undefined>(undefined);
  const dirty = !!original && original.content !== content;

  const load = useCallback(async () => {
    if (!path || pending.current) return;
    const request = pending.current = new AbortController();
    setLoading(true);
    try {
      const value = await readJson<MemoryDocument>(await apiFetch(path, { signal: request.signal }));
      if (request.signal.aborted) return;
      setOriginal(value);
      setContent(value.content);
      setFailure(undefined);
    } catch {
      if (!request.signal.aborted) setFailure("load");
    } finally {
      if (pending.current === request) {
        pending.current = undefined;
        setLoading(false);
      }
    }
  }, [path]);

  useEffect(() => {
    setOriginal(undefined);
    setConfirmReload(false);
    setContent("");
    setFailure(undefined);
    setLoading(false);
    setSaving(false);
    void load();
    return () => {
      pending.current?.abort();
      pending.current = undefined;
    };
  }, [load]);

  const save = async () => {
    if (!dirty) return;
    if (!path || !original || pending.current) throw new Error(t("memory.notReady"));
    const request = pending.current = new AbortController();
    setSaving(true);
    try {
      const body: MemoryWrite = { content, baseRevision: original.revision };
      const value = await readJson<MemoryDocument>(await apiFetch(path, {
        method: "PUT", signal: request.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      }));
      if (request.signal.aborted) throw new Error(t("memory.save"));
      setOriginal(value);
      setContent(value.content);
      setFailure(undefined);
    } catch (cause) {
      const status = cause instanceof ApiError ? cause.status : undefined;
      const reason = status === 409 ? "conflict" : status === 413 ? "large" : "save";
      if (!request.signal.aborted) setFailure(reason);
      throw new Error(t(`memory.${reason}`));
    } finally {
      if (pending.current === request) {
        pending.current = undefined;
        setSaving(false);
      }
    }
  };
  return { dirty, save, content, setContent, failure, loading, saving, reload: load, ready: !!original, confirmReload, setConfirmReload };
}
