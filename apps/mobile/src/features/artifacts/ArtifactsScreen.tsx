import { imagePreviewMime } from "../../../../../shared/file-preview";
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { ActivityIndicator, Modal, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { ArrowUpDown, ChevronRight, Download, FileText, Folder, MoreVertical, RefreshCw, Trash2 } from "lucide-react-native";
import type { ArtifactEntry } from "../../../../../shared/artifacts";
import { AnchoredMenuContent } from "../../components/AnchoredMenu";
import { ConfirmationDialogContent } from "../../components/ConfirmationDialog";
import { IconButton } from "../../components/IconButton";
import { Screen } from "../../components/Screen";
import { rowMenuTrigger, TactileListRow } from "../../components/TactileListRow";
import { TactilePressable } from "../../components/TactilePressable";
import { TextButton } from "../../components/TextButton";
import { useDismissOnBack } from "../../hooks/useDismissOnBack";
import { controlSizes, radii, useTheme, useThemeStyles, type ThemeColors, type ThemeStateColors } from "../../theme";
import { artifactDownloadUrl, deleteArtifact, loadArtifacts } from "./api";
import { ErrorNotice } from "../../components/ErrorNotice";
import { ApiError, errorMessage } from "../../api/errors";
import { useTranslation } from "../../i18n";
import { downloadFile } from "../../utils/download";

import { artifactMetadata, artifactSortOptions, DEFAULT_ARTIFACT_SORT, isArtifactSort, sortArtifacts, type ArtifactSort } from "./presentation";

const SORT_STORAGE_KEY = "piko.artifacts.sort";
// Keep rapid selections ordered, including when this screen unmounts and opens again.
let sortWrites = Promise.resolve();
type MenuState = { left: number; top: number } & ({ kind: "entry"; entry: ArtifactEntry } | { kind: "sort" });

type ArtifactsScreenProps = {
  topInset: number;
  bottomInset: number;
  onPreview: (file: ArtifactEntry) => void;
  onToast: (message: string) => void;
};

/** Keep this owner mounted after the first visit; only the view is discarded when hidden. */
export function ArtifactsTab({ topInset, bottomInset, onPreview, onToast, visible }: ArtifactsScreenProps & { visible: boolean }) {
  const { colors } = useTheme();
  const { t, language } = useTranslation();
  const styles = useThemeStyles(createStyles);
  const [path, setPath] = useState("");
  const [entries, setEntries] = useState<ArtifactEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const loadedPath = useRef<string | undefined>(undefined);
  const requestVersion = useRef(0);
  const currentPath = useRef(path);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const [revision, setRevision] = useState(0);
  const [sort, setSort] = useState<ArtifactSort>(DEFAULT_ARTIFACT_SORT);
  const [sortReady, setSortReady] = useState(false);
  const [menu, setMenu] = useState<MenuState>();
  const [pendingDelete, setPendingDelete] = useState<ArtifactEntry>();
  const [deletingPath, setDeletingPath] = useState<string>();
  const deletingRef = useRef<string | undefined>(undefined);
  const anchors = useRef(new Map<string, ComponentRef<typeof View>>());
  const sortAnchor = useRef<ComponentRef<typeof View>>(null);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const { width, height } = useWindowDimensions();
  const sortedEntries = useMemo(() => sortArtifacts(entries, sort), [entries, sort]);
  const listLoading = (loading && loadedPath.current !== path) || !sortReady;

  useEffect(() => {
    let active = true;
    void sortWrites.then(() => AsyncStorage.getItem(SORT_STORAGE_KEY)).then(value => {
      if (active && isArtifactSort(value)) setSort(value);
    }).catch(() => {}).finally(() => { if (active) setSortReady(true); });
    return () => { active = false; };
  }, []);

  const refresh = useCallback(() => setRevision(value => value + 1), []);
  useDismissOnBack(!!menu, () => setMenu(undefined));
  useEffect(() => { setMenu(undefined); }, [width, height]);
  useEffect(() => {
    if (!visible) {
      setMenu(undefined);
      setPendingDelete(undefined);
      return;
    }
    const controller = new AbortController();
    const version = ++requestVersion.current;
    const valid = () => !controller.signal.aborted && requestVersion.current === version;
    setLoading(true);
    setError("");
    void loadArtifacts(path, controller.signal).then(result => {
      if (!valid()) return;
      loadedPath.current = path;
      setEntries(result.entries);
    }).catch(cause => {
      if (!valid()) return;
      // A 404 from the directory endpoint confirms this folder no longer exists.
      if (path && cause instanceof ApiError && cause.status === 404) {
        const parent = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
        currentPath.current = parent;
        loadedPath.current = undefined;
        setEntries([]);
        setPath(parent);
        return;
      }
      setError(errorMessage(cause, t(loadedPath.current === path ? "artifacts.refreshFailed" : "artifacts.loadFailed"), t));
    }).finally(() => {
      if (valid()) setLoading(false);
    });
    return () => { controller.abort(); ++requestVersion.current; };
  }, [path, revision, t, visible]);

  const segments = path ? path.split("/") : [];
  const navigateTo = (value: string) => {
    if (value === currentPath.current) return;
    ++requestVersion.current;
    currentPath.current = value;
    loadedPath.current = undefined;
    setEntries([]);
    setError("");
    setLoading(true);
    setPath(value);
  };
  const openEntry = (entry: ArtifactEntry) => {
    if (deletingRef.current === entry.path) return;
    if (entry.kind === "directory") navigateTo(entry.path);
    else onPreview(entry);
  };
  const openMenu = (entry: ArtifactEntry) => {
    if (deletingRef.current === entry.path) return;
    anchors.current.get(entry.path)?.measureInWindow((x, y, w, h) => {
      if (!visibleRef.current || deletingRef.current === entry.path) return;
      const menuWidth = 176;
      const menuHeight = entry.kind === "file" ? 112 : 64;
      const below = y + h + 4;
      const top = Math.max(10, below + menuHeight <= height - 10 ? below : y - menuHeight - 4);
      setMenu({
        kind: "entry", entry,
        left: Math.max(10, Math.min(width - menuWidth - 10, x + w - menuWidth)),
        top,
      });
    });
  };
  const openSortMenu = () => {
    sortAnchor.current?.measureInWindow((x, y, w, h) => {
      if (!visibleRef.current) return;
      const menuWidth = Math.min(232, width - 20);
      const menuHeight = artifactSortOptions.length * 48 + 2;
      const below = y + h + 4;
      setMenu({
        kind: "sort",
        left: Math.max(10, Math.min(width - menuWidth - 10, x + w - menuWidth)),
        top: Math.max(10, below + menuHeight <= height - 10 ? below : y - menuHeight - 4),
      });
    });
  };
  const selectSort = (value: ArtifactSort) => {
    setMenu(undefined);
    if (sort === value) return;
    setSort(value);
    sortWrites = sortWrites.then(() => AsyncStorage.setItem(SORT_STORAGE_KEY, value)).catch(() => {});
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: 0, animated: false }));
  };
  const download = (entry: ArtifactEntry) => {
    if (deletingRef.current === entry.path) return;
    setMenu(undefined);
    void downloadFile(artifactDownloadUrl(entry.path)).catch(() => {
      onToast(t("artifacts.downloadFailed"));
    });
  };
  const confirmDelete = (entry: ArtifactEntry) => {
    if (deletingRef.current !== undefined) return;
    setMenu(undefined);
    setPendingDelete(entry);
  };
  const remove = async () => {
    const deleted = pendingDelete;
    if (!deleted || deletingRef.current !== undefined) return;
    deletingRef.current = deleted.path;
    setDeletingPath(deleted.path);
    setPendingDelete(undefined);
    try {
      await deleteArtifact(deleted.path);
      // Invalidate listings started before the mutation, even if abort is ignored.
      ++requestVersion.current;
      setEntries(previous => loadedPath.current === currentPath.current
        ? previous.filter(entry => entry.path !== deleted.path) : previous);
    } catch (cause) {
      ++requestVersion.current;
      onToast(errorMessage(cause, t("posts.deleteUnconfirmed"), t));
    } finally {
      deletingRef.current = undefined;
      setDeletingPath(undefined);
      // Reconcile on both success and ambiguous failure; never retry the deletion.
      refresh();
    }
  };

  if (!visible) return null;

  return (
    <Screen testID="artifacts-screen" topInset={topInset} bottomInset={bottomInset} scrollRef={scrollRef}>
      <View style={styles.header}>
        {segments.length ? (
          <TextButton
            label={t("artifacts.root")}
            hint={t("artifacts.root")}
            onPress={() => navigateTo("")}
            variant="plain"
            style={styles.headerTitleHit}
            faceStyle={styles.headerTitleFace}
          >
            <Text style={styles.headerTitle}>{t("artifacts.title")}</Text>
          </TextButton>
        ) : (
          <Text style={styles.headerTitle}>{t("artifacts.title")}</Text>
        )}
        {segments.length ? (
          <ScrollView
            horizontal
            style={styles.headerCrumbs}
            contentContainerStyle={styles.breadcrumb}
            showsHorizontalScrollIndicator={false}
            testID="artifact-breadcrumb"
          >
            {segments.map((segment, index) => {
              const value = segments.slice(0, index + 1).join("/");
              const current = index === segments.length - 1;
              return (
                <View key={value} style={styles.crumbSegment}>
                  <ChevronRight size={13} color={colors.muted} />
                  <TextButton label={t("artifacts.openFolder", { name: segment })} onPress={() => navigateTo(value)} variant="plain" style={styles.crumbHit} faceStyle={styles.crumbFace}>
                    <Text numberOfLines={1} style={[styles.crumbText, current && styles.crumbCurrent]}>{segment}</Text>
                  </TextButton>
                </View>
              );
            })}
          </ScrollView>
        ) : <View style={styles.headerSpacer} />}
        <View ref={sortAnchor} collapsable={false}>
          <IconButton
            label={t("artifacts.sort")}
            hint={t("artifacts.sortHint")}
            accessibilityState={{ expanded: menu?.kind === "sort" }}
            disabled={!sortReady}
            onPress={openSortMenu}
            testID="artifact-sort-button"
          >
            <ArrowUpDown size={20} strokeWidth={1.8} color={colors.text} />
          </IconButton>
        </View>
        <IconButton label={t("artifacts.refresh")} hint={t("artifacts.refreshHint")} onPress={refresh}>
          <RefreshCw size={19} strokeWidth={1.8} color={colors.text} />
        </IconButton>
      </View>

      {!!error && <ErrorNotice message={error} actionLabel={t("artifacts.reload")} onAction={refresh} busy={loading}
        testID="artifacts-load-error" />}
      {listLoading && <ActivityIndicator accessibilityLabel={t("artifacts.loading")} color={colors.muted} />}
      {!listLoading && (!error || loadedPath.current === path) && !entries.length && (
        <Text style={styles.empty}>
          {t(path ? "artifacts.emptyFolder" : "artifacts.emptyRoot")}
        </Text>
      )}
      {!listLoading && sortedEntries.map(entry => (
        <TactileListRow key={entry.path} surfaceVariant="card" style={styles.rowCard}>
          <TactilePressable
            accessibilityRole="button"
            accessibilityLabel={t(entry.kind === "directory" ? "artifacts.openFolder" : "artifacts.viewFile", { name: entry.name })}
            accessibilityHint={t(entry.kind === "directory" ? "artifacts.enter" : (entry.preview || imagePreviewMime(entry.name)) ? "artifacts.preview" : "artifacts.info")}
            disabled={deletingPath === entry.path}
            onPress={() => openEntry(entry)}
            scaleTo={1}
            style={styles.rowHit}
            faceStyle={styles.row}
            stateFill={false}
            variant="plain"
            testID={`artifact-${entry.kind}`}
          >
            {entry.kind === "directory"
              ? <Folder size={21} strokeWidth={1.8} color={colors.muted} />
              : <FileText size={21} strokeWidth={1.8} color={colors.muted} />}
            <View style={styles.rowInfo}>
              <Text numberOfLines={1} style={styles.name}>{entry.name}</Text>
              <Text numberOfLines={1} style={styles.meta}>
                {artifactMetadata(entry, new Date(), language)}
              </Text>
            </View>
          </TactilePressable>
          <View
            collapsable={false}
            {...rowMenuTrigger}
            style={styles.menuSlot}
            ref={node => { if (node) anchors.current.set(entry.path, node); else anchors.current.delete(entry.path); }}
          >
            <TactilePressable
              accessibilityRole="button"
              accessibilityLabel={t(entry.kind === "directory" ? "artifacts.moreFolder" : "artifacts.moreFile", { name: entry.name })}
              accessibilityHint={t(entry.kind === "file" ? "artifacts.downloadDelete" : "artifacts.deleteFolder")}
              accessibilityState={{ expanded: menu?.kind === "entry" && menu.entry.path === entry.path }}
              disabled={deletingPath === entry.path}
              onPress={() => openMenu(entry)}
              scaleTo={0.94}
              style={styles.menuHit}
              faceStyle={styles.menuFace}
              stateFill={false}
              variant="plain"
              testID="artifact-item-menu-button"
            >
              <MoreVertical size={20} strokeWidth={1.8} color={colors.muted} />
            </TactilePressable>
          </View>
        </TactileListRow>
      ))}

      <Modal
        transparent
        visible={!!menu || !!pendingDelete}
        animationType="fade"
        onRequestClose={() => { if (!pendingDelete) setMenu(undefined); }}
      >
        {pendingDelete ? (
          <ConfirmationDialogContent
            title={t("tasks.deleteTitle", { title: pendingDelete.name })}
            message={t(pendingDelete.kind === "directory" ? "artifacts.deleteFolderMessage" : "artifacts.deleteFileMessage")}
            onCancel={() => setPendingDelete(undefined)}
            onConfirm={() => void remove()}
            testID="artifact-delete-dialog"
          />
        ) : menu?.kind === "sort" ? (
          <AnchoredMenuContent
            left={menu.left}
            top={menu.top}
            width={Math.min(232, width - 20)}
            closeLabel={t("artifacts.closeSort")}
            label={t("artifacts.sortLabel")}
            onClose={() => setMenu(undefined)}
            testID="artifact-sort-menu"
            actions={artifactSortOptions.map(option => ({
              id: option.value,
              label: t(option.label),
              accessibilityLabel: t(option.label),
              selected: option.value === sort,
              onPress: () => selectSort(option.value),
            }))}
          />
        ) : menu?.kind === "entry" ? (
          <AnchoredMenuContent
            left={menu.left}
            top={menu.top}
            closeLabel={t("artifacts.closeMenu")}
            onClose={() => setMenu(undefined)}
            testID="artifact-item-menu"
            actions={[
              ...(menu.entry.kind === "file" ? [{
                id: "download",
                label: t("artifacts.download"),
                accessibilityLabel: t("artifacts.downloadNamed", { name: menu.entry.name }),
                icon: <Download size={18} strokeWidth={1.8} color={colors.text} />,
                onPress: () => download(menu.entry),
              }] : []),
              {
                id: "delete",
                label: t("common.delete"),
                accessibilityLabel: t("artifacts.deleteNamed", { name: menu.entry.name }),
                hint: t(menu.entry.kind === "directory" ? "artifacts.deleteFolderHint" : "artifacts.deleteFileHint"),
                icon: <Trash2 size={18} strokeWidth={1.8} color={colors.danger} />,
                destructive: true,
                disabled: deletingPath !== undefined,
                onPress: () => confirmDelete(menu.entry),
              },
            ]}
          />
        ) : null}
      </Modal>
    </Screen>
  );
}

function createStyles(colors: ThemeColors, _stateColors: ThemeStateColors) {
  return StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44, marginBottom: 4 },
  headerTitle: { fontSize: 22, fontWeight: "600", color: colors.text, flexShrink: 1 },
  headerTitleHit: { flexShrink: 0 },
  headerTitleFace: { minHeight: 44, paddingHorizontal: 0, paddingVertical: 0, justifyContent: "flex-start" },
  headerCrumbs: { flex: 1, minWidth: 0 },
  breadcrumb: { alignItems: "center", minHeight: 36, paddingRight: 4 },
  headerSpacer: { flex: 1, minWidth: 0 },
  crumbSegment: { flexDirection: "row", alignItems: "center", gap: 1 },
  crumbHit: { flexShrink: 0 },
  crumbFace: { minHeight: 32, paddingHorizontal: 4, paddingVertical: 4, gap: 4 },
  crumbText: { maxWidth: 140, color: colors.muted, fontSize: 16 },
  crumbCurrent: { color: colors.muted, fontWeight: "500" },
  rowCard: { flexDirection: "row", alignItems: "stretch", gap: 0 },
  rowHit: { flex: 1, minWidth: 0, alignSelf: "stretch" },
  row: {
    flex: 1,
    alignSelf: "stretch",
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 12,
    paddingHorizontal: 16,
    borderTopLeftRadius: radii.card,
    borderBottomLeftRadius: radii.card,
  },
  menuSlot: { width: 52, alignItems: "center", justifyContent: "center" },
  menuHit: { flex: 1, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  menuFace: { width: controlSizes.md, height: controlSizes.md, alignSelf: "center", borderRadius: controlSizes.md / 2, alignItems: "center", justifyContent: "center" },
  rowInfo: { flex: 1, minWidth: 0, gap: 4 },
  name: { color: colors.text, fontSize: 15, fontWeight: "500" },
  meta: { color: colors.muted, fontSize: 12 },
  empty: { paddingHorizontal: 4, paddingVertical: 10, color: colors.muted, fontSize: 14, lineHeight: 21 },
  notice: { alignItems: "flex-start", gap: 6 },
  error: { color: colors.danger, fontSize: 14, lineHeight: 21 },
  buttonText: { color: colors.text, fontSize: 14, fontWeight: "500" },
  });
}
