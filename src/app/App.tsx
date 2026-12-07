import { ActionIcon, AppShell, Button, Center, Group, Loader, Modal, Stack, Text, Title, Tooltip } from "@mantine/core";
import { IconBroadcast, IconFolderOpen, IconReload, IconScan, IconX } from "@tabler/icons-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { findLazerEdit } from "../core/lazer-edit";
import { findEditorMapset, isLazerEditFolder, isMapsetInSongs, MAPSET_REFRESH_MS, type MapsetSelection, type RefreshReason, selectRecentMapset } from "../core/mapset-selection";
import { type MapsetHistory, recordMapsetVisit } from "../core/mapset-history";
import {
  bringWindowToFront, defaultSongsFolder, inTauri, type LazerMapset, type LazerMapsetRequest, type MapsetFolder, openLazerMapset, pickFolder, readMapset, recentMapsets,
  resolveLazerLibrary, resolveSongsFolder, revealMapsetFile,
} from "./backend";
import { useLanguage } from "./language";
import { useIsland } from "./island-state";
import { IslandMorph, IslandStatus } from "./IslandView";
import { useLazerEdits } from "./lazer-edits";
import { useLazerFeed } from "./lazer-feed";
import { dialogMotion } from "./theme";
import { useMapsetFeed } from "./mapset-feed";
import { MapsetList } from "./MapsetList";
import { MapsetSwitchNotice } from "./MapsetSwitchNotice";
import { MapsetWorkspace } from "./MapsetWorkspace";
import { useReducedMotion } from "./motion";
import { Settings } from "./Settings";
import { useStableEditor } from "./stable-editor";
import { streamCompanionFeed } from "./stream-companion";
import { AboutLinks, TitleBar } from "./TitleBar";
import { tosuFeed } from "./tosu";
import "./workbench.css";

const SONGS_KEY = "songsFolder";
const AUTO_KEY = "autoDetectMapset";
const LAZER_KEY = "showLazerBeatmap";
const LAZER_ACTIVITY = {
  "Song select": "lazer.activity.select",
  Editing: "lazer.activity.editing",
  Playing: "lazer.activity.playing",
} as const;
const LAZER_FOLDER_KEY = "lazerDataFolder";
const EDITOR_NOTICE_MS = 2_000;
const RELOAD_NOTICE_MS = 800;

export function App() {
  const reducedMotion = useReducedMotion();
  const { t } = useLanguage();
  // Long-lived callbacks read the current language through this, so they never go stale.
  const text = useRef(t);
  text.current = t;
  const island = useIsland().current;
  const [songs, setSongs] = useState<string | null>(null);
  const [starting, setStarting] = useState(true);
  const [recent, setRecent] = useState<MapsetFolder[]>([]);
  const [latestSaved, setLatestSaved] = useState<MapsetFolder | null>(null);
  const [selected, setSelected] = useState<MapsetSelection | null>(null);
  const [history, setHistory] = useState<MapsetHistory>({ paths: [], index: -1 });
  const [tab, setTab] = useState<string | null>("copier");
  const [auto, setAuto] = useState(() => localStorage.getItem(AUTO_KEY) !== "false");
  const [showLazer, setShowLazer] = useState(() => localStorage.getItem(LAZER_KEY) === "true");
  const [lazerFolder, setLazerFolder] = useState(() => localStorage.getItem(LAZER_FOLDER_KEY));
  const [lazerLibrary, setLazerLibrary] = useState<{ path: string | null; checking?: boolean; error?: string }>({ path: null });
  const [lazerInspection, setLazerInspection] = useState<LazerMapset | null>(null);
  const [openingLazer, setOpeningLazer] = useState(false);
  const [lazerError, setLazerError] = useState<string | null>(null);
  const [modal, setModal] = useState<"mapsets" | "settings" | "about" | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkingMap, setCheckingMap] = useState(false);
  const [reloadNotice, setReloadNotice] = useState(false);
  const [applying, setApplying] = useState(false);
  const [manualSelection, setManualSelection] = useState(false);
  const [lastEditorFeeds, setLastEditorFeeds] = useState<{
    companion: ReturnType<typeof useMapsetFeed>;
    tosu: ReturnType<typeof useMapsetFeed>;
  } | null>(null);
  const [editorNoticeUntil, setEditorNoticeUntil] = useState<number | null>(null);
  const [windowError, setWindowError] = useState<string | null>(null);
  const [mapsetNotice, setMapsetNotice] = useState<"new" | "changed" | null>(null);
  const configured = useRef<string | null>(null);
  const scanBusy = useRef(false);
  const writeBusy = useRef(false);
  const lazerRequest = useRef(0);
  const observed = useRef<MapsetFolder[]>([]);
  const lastSelection = useRef<MapsetSelection | null>(null);
  const lastCurrentPath = useRef<string | null>(null);
  const internalSaves = useRef(new Map<string, { saved: number; previous: number }>());
  const editorFile = useStableEditor(songs);
  const lazer = useLazerFeed(showLazer);
  const lazerEdits = useLazerEdits(true);
  // Leaving lazer's Edit externally screen imports and removes the folder, so one seen at song select
  // or during play is left over from a session lazer closed without Finish.
  const lazerAway = lazer?.activity === "Song select" || lazer?.activity === "Playing";
  const lazerBeatmapReport = lazer?.beatmap ?? null;
  const lazerEdit = useMemo(() => lazerAway ? null : findLazerEdit(lazerEdits.folders, lazerBeatmapReport, lazerEdits.fresh),
    [lazerAway, lazerEdits, lazerBeatmapReport]);
  const lazerEditPath = lazerEdit?.path ?? null;
  const lazerEditSaved = lazerEdit?.saved ?? null;
  // The Edit externally folder already opened, or passed over by choosing another mapset.
  const followedLazerEdit = useRef<string | null>(null);
  // What was open before the app moved to an Edit externally folder, to go back to after Finish.
  const beforeLazerEdit = useRef<{ lazer: string } | { path: string } | null>(null);
  const currentView = useRef<{ lazer: string } | { path: string } | null>(null);
  const inspectLazerLatest = useRef<(selection: LazerMapsetRequest) => Promise<void>>(async () => {});
  const lazerReturn = useRef<LazerMapsetRequest | null>(null);
  const editorMapset = useMemo(() => findEditorMapset(recent, editorFile), [recent, editorFile]);
  // Whichever the mapper did last wins: mounting a set with lazer's Edit externally, or opening a
  // file in the osu!stable editor. A stable editor left open doesn't hide a set mounted after it.
  const [lazerEditOverEditor, setLazerEditOverEditor] = useState<string | null>(null);
  const lastLazerEditPath = useRef<string | null>(null);
  const lastEditorFile = useRef<string | null>(null);
  useEffect(() => {
    if (lazerEditPath && lazerEditPath !== lastLazerEditPath.current) setLazerEditOverEditor(lazerEditPath);
    lastLazerEditPath.current = lazerEditPath;
  }, [lazerEditPath]);
  useEffect(() => {
    if (editorFile && editorFile !== lastEditorFile.current) setLazerEditOverEditor(null);
    lastEditorFile.current = editorFile;
  }, [editorFile]);
  const stableEditorLive = Boolean(editorFile) && !(lazerEditPath && lazerEditOverEditor === lazerEditPath);
  const companion = useMapsetFeed(navigator.userAgent.includes("Windows") ? songs : null, streamCompanionFeed);
  const tosu = useMapsetFeed(songs, tosuFeed);
  const streamCompanionFolder = companion === lastEditorFeeds?.companion ? null : companion?.name ?? null;
  const tosuFolder = tosu === lastEditorFeeds?.tosu ? null : tosu?.name ?? null;
  const companionMapset = streamCompanionFolder
    ? recent.find(({ name }) => name.toLowerCase() === streamCompanionFolder.toLowerCase())
    : undefined;
  const tosuMapset = recent.find(({ name }) => name === tosuFolder);
  const liveMapset = stableEditorLive ? editorMapset : lazerEdit ?? companionMapset ?? tosuMapset ?? null;
  const currentMapset = liveMapset ?? (stableEditorLive || lastEditorFeeds ? null : latestSaved);
  const currentPath = currentMapset?.path ?? null;
  const missingLiveMapset = editorFile
    ? editorMapset ? null : editorFile
    : (companionMapset ? null : streamCompanionFolder) ?? (tosuMapset ? null : tosuFolder);

  useEffect(() => {
    // After editing, wait for a fresh live selection. Existing reports and save dates can be stale.
    if (editorFile) setLastEditorFeeds({ companion, tosu });
  }, [editorFile, companion, tosu]);

  const closeLazerMapset = useCallback(() => {
    lazerRequest.current++;
    setOpeningLazer(false);
    setLazerInspection(null);
    setLazerError(null);
  }, []);

  const configureSongs = useCallback(async (path: string | null, restoring = false) => {
    if (!path) {
      setModal("settings");
      return;
    }
    if (scanBusy.current || writeBusy.current) return;
    scanBusy.current = true;
    setChecking(true);
    setSettingsError(null);
    try {
      const valid = await resolveSongsFolder(path).catch(async (error: unknown) => {
        if (!restoring) throw error;
        // A saved Songs drive may still be waking up when the window opens.
        await new Promise((resolve) => window.setTimeout(resolve, 800));
        return resolveSongsFolder(path);
      });
      let initialError: string | null = null;
      const list = await recentMapsets(valid).catch((error: unknown) => {
        initialError = text.current("app.scanFailed", { error: String(error) });
        return configured.current === valid ? observed.current : [];
      });
      if (configured.current !== valid) setLastEditorFeeds(null);
      configured.current = valid;
      observed.current = list;
      lastCurrentPath.current = list[0]?.path ?? null;
      internalSaves.current.clear();
      localStorage.setItem(SONGS_KEY, valid);
      setSongs(valid);
      setRecent(list);
      setLatestSaved(list[0] ?? null);
      setScanError(initialError);
      closeLazerMapset();
      setSelected(selectRecentMapset(null, list, "scan"));
      setManualSelection(false);
      setMapsetNotice(null);
      setModal(null);
    } catch (err) {
      setSettingsError(String(err));
      setModal("settings");
    } finally {
      scanBusy.current = false;
      setChecking(false);
    }
  }, [closeLazerMapset]);

  const refreshLazerLibrary = useCallback(async (folder: string | null) => {
    if (!inTauri) return null;
    setLazerLibrary((library) => ({ path: library.path, checking: true }));
    try {
      const path = await resolveLazerLibrary(folder);
      setLazerLibrary({ path });
      return path;
    } catch (error) {
      setLazerLibrary((library) => ({ path: library.path, error: String(error) }));
      return null;
    }
  }, []);

  useEffect(() => {
    async function start() {
      try {
        const saved = localStorage.getItem(SONGS_KEY);
        const lazerPath = refreshLazerLibrary(localStorage.getItem(LAZER_FOLDER_KEY));
        const path = saved ?? await defaultSongsFolder();
        if (path || (localStorage.getItem(LAZER_KEY) !== "true" && !(await lazerPath))) {
          await configureSongs(path, Boolean(saved));
        }
      } catch (error) {
        setSettingsError(String(error));
        setModal("settings");
      } finally {
        setStarting(false);
      }
    }
    void start();
  }, [configureSongs, refreshLazerLibrary]);

  const refresh = useCallback(async (reason: RefreshReason, writtenPath?: string) => {
    if (scanBusy.current || (writeBusy.current && reason !== "written")) return;
    const folder = configured.current;
    scanBusy.current = true;
    setChecking(true);
    try {
      const list = folder ? await recentMapsets(folder) : [];
      if (writtenPath) {
        const written = list.find(({ path }) => path === writtenPath);
        const previous = observed.current.find(({ path }) => path === writtenPath)?.saved ?? -1;
        if (written && written.saved !== previous) {
          internalSaves.current.set(writtenPath, {
            saved: written.saved,
            previous: internalSaves.current.get(writtenPath)?.previous ?? previous,
          });
        }
      }
      const previousPaths = new Set(observed.current.map(({ path }) => path));
      if (list.some(({ path }) => !previousPaths.has(path))) setMapsetNotice("new");
      observed.current = list;
      setSettingsError(null);
      setScanError(null);
      setRecent(list);
      let latest: MapsetFolder | null = null;
      let latestTime = -1;
      for (const mapset of list) {
        const internal = internalSaves.current.get(mapset.path);
        if (internal && internal.saved !== mapset.saved) internalSaves.current.delete(mapset.path);
        const externalTime = internal?.saved === mapset.saved ? internal.previous : mapset.saved;
        if (externalTime > latestTime) {
          latest = mapset;
          latestTime = externalTime;
        }
      }
      setLatestSaved(latest);
      setSelected((current) => selectRecentMapset(current, list, reason));
    } catch (err) {
      setScanError(text.current("app.songsUnavailable", { error: String(err) }));
      if (reason === "manual") setSelected((current) => selectRecentMapset(current, [], reason));
    } finally {
      scanBusy.current = false;
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!songs) return;
    const timer = window.setInterval(() => { void refresh("scan"); }, MAPSET_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [songs, refresh]);

  useEffect(() => {
    if (missingLiveMapset) void refresh("scan");
  }, [missingLiveMapset, refresh]);

  useEffect(() => {
    const previous = lastCurrentPath.current;
    lastCurrentPath.current = currentPath;
    if (previous && currentPath && previous !== currentPath) {
      setMapsetNotice((notice) => notice === "new" ? notice : "changed");
    }
  }, [currentPath]);

  useEffect(() => {
    const previous = lastSelection.current;
    lastSelection.current = selected;
    const updated = selected && previous?.path === selected.path
      && previous.saved !== selected.saved && previous.revision !== selected.revision;
    if (!updated) {
      setReloadNotice(false);
      return;
    }
    setReloadNotice(true);
    const timer = window.setTimeout(() => setReloadNotice(false), RELOAD_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [selected]);

  async function findSongs() {
    setSettingsError(null);
    try {
      const found = await defaultSongsFolder();
      if (found) await configureSongs(found);
      else setSettingsError(t("settings.stable.notFound"));
    } catch (err) {
      setSettingsError(String(err));
    }
  }

  async function chooseSongs() {
    try {
      const picked = await pickFolder(text.current("app.pickSongs"));
      if (picked) await configureSongs(picked);
    } catch (err) {
      setSettingsError(String(err));
    }
  }

  const openMapset = useCallback((path: string, saved: number | null) => {
    closeLazerMapset();
    setSelected((selection) => selection?.path === path ? selection : { path, saved, revision: 0 });
    setFolderError(null);
    setModal(null);
  }, [closeLazerMapset]);

  const visitedPath = selected?.path;
  useEffect(() => {
    if (visitedPath) setHistory((previous) => recordMapsetVisit(previous, visitedPath));
  }, [visitedPath]);

  function selectMapset(path: string) {
    if (writeBusy.current) return;
    if (lazerEditPath) followedLazerEdit.current = lazerEditPath;
    if (path !== lazerEditPath) beforeLazerEdit.current = null;
    else if (!beforeLazerEdit.current && selected?.path !== path) beforeLazerEdit.current = currentView.current;
    openMapset(path, (recent.find((mapset) => mapset.path === path) ?? lazerEdits.folders.find((mapset) => mapset.path === path))?.saved ?? null);
    setManualSelection(path !== currentMapset?.path);
  }

  function navigateMapsetHistory(offset: -1 | 1) {
    const index = history.index + offset;
    const path = history.paths[index];
    if (!path || writeBusy.current) return;
    setHistory({ ...history, index });
    selectMapset(path);
  }

  const pending = !lazerInspection && currentMapset && selected && currentMapset.path !== selected.path ? currentMapset : null;
  const goToCurrent = useCallback(() => {
    if (!pending || writeBusy.current) return;
    openMapset(pending.path, pending.saved);
    setManualSelection(false);
  }, [openMapset, pending]);

  useEffect(() => {
    if (pending && auto && !manualSelection && !modal && !applying && !openingLazer && (liveMapset || !checking)) {
      goToCurrent();
    }
  }, [pending, liveMapset, auto, manualSelection, modal, applying, openingLazer, checking, goToCurrent]);

  useEffect(() => {
    const followed = followedLazerEdit.current;
    if (!lazerEditPath) {
      followedLazerEdit.current = null;
      const back = beforeLazerEdit.current;
      beforeLazerEdit.current = null;
      const view = currentView.current;
      const showingFollowed = followed !== null && view !== null && "path" in view && view.path === followed;
      if (!followed || writeBusy.current) return;
      // Finish in lazer imports the copy and removes its folder. Go back to what was open before:
      // lazer's library copy again (now with the imported changes), or the earlier mapset.
      if (showingFollowed && back && "lazer" in back) {
        setSelected(null);
        void inspectLazerLatest.current(lazerReturn.current ?? { localId: back.lazer });
      } else if (showingFollowed && back && "path" in back && back.path !== followed) {
        openMapset(back.path, null);
        setManualSelection(back.path !== currentPath);
      } else if (!currentPath) {
        // With no other current mapset to move to, leave the removed folder instead of showing it as missing.
        setSelected((selection) => selection?.path === followed ? null : selection);
      }
      return;
    }
    // Edit externally is the mapper choosing this set, so open a newly mounted folder once, even
    // from a read-only lazer preview or with nothing open. Mounting the same set again reloads it.
    // A file opened in the osu!stable editor (Windows) after the mount takes over instead.
    if (lazerEditPath === followed || !auto || stableEditorLive || modal || applying || openingLazer) return;
    followedLazerEdit.current = lazerEditPath;
    if (!beforeLazerEdit.current && currentView.current && !("path" in currentView.current && currentView.current.path === lazerEditPath)) {
      beforeLazerEdit.current = currentView.current;
    }
    closeLazerMapset();
    setSelected((selection) => ({
      path: lazerEditPath,
      saved: lazerEditSaved,
      revision: selection?.path === lazerEditPath ? selection.revision + 1 : 0,
    }));
    setFolderError(null);
    setManualSelection(false);
    // The mapper is in lazer and about to edit, so show the editable copy in front of it.
    void bringWindowToFront().catch(() => {});
  }, [lazerEditPath, lazerEditSaved, currentPath, auto, stableEditorLive, modal, applying, openingLazer, closeLazerMapset, openMapset]);

  useEffect(() => {
    if (editorNoticeUntil === null) return;
    const timer = window.setTimeout(() => setEditorNoticeUntil(null), Math.max(0, editorNoticeUntil - Date.now()));
    return () => window.clearTimeout(timer);
  }, [editorNoticeUntil]);

  async function chooseMapset() {
    setPickerError(null);
    try {
      const picked = await pickFolder(text.current("app.pickMapset"));
      if (!picked) return;
      const mapset = await readMapset(picked);
      if (!mapset.osu.length) throw new Error(text.current("app.noDifficulties"));
      selectMapset(picked);
    } catch (err) {
      setPickerError(String(err));
    }
  }

  function changeAuto(value: boolean) {
    setAuto(value);
    if (value) setManualSelection(false);
    localStorage.setItem(AUTO_KEY, String(value));
  }

  function changeLazer(value: boolean) {
    setShowLazer(value);
    localStorage.setItem(LAZER_KEY, String(value));
  }

  function changeLazerFolder(path: string | null) {
    setLazerFolder(path);
    setLazerError(null);
    if (path) localStorage.setItem(LAZER_FOLDER_KEY, path);
    else localStorage.removeItem(LAZER_FOLDER_KEY);
  }

  async function chooseLazerFolder() {
    try {
      const path = await pickFolder(text.current("app.pickLazer"));
      if (path && await refreshLazerLibrary(path)) changeLazerFolder(path);
    } catch (error) {
      setSettingsError(String(error));
    }
  }

  async function findLazerFolder() {
    if (await refreshLazerLibrary(null)) changeLazerFolder(null);
  }

  async function inspectLazer(selection: LazerMapsetRequest) {
    if (openingLazer || writeBusy.current) return;
    if (lazerEditPath) followedLazerEdit.current = lazerEditPath;
    beforeLazerEdit.current = null;
    const request = ++lazerRequest.current;
    const fromPicker = "localId" in selection;
    setOpeningLazer(true);
    setLazerError(null);
    if (fromPicker) setPickerError(null);
    try {
      const mapset = await openLazerMapset(fromPicker ? lazerLibrary.path : lazerFolder, selection);
      if (request === lazerRequest.current) {
        setLazerInspection(mapset);
        if (fromPicker) setModal(null);
      }
    } catch (error) {
      if (request === lazerRequest.current) {
        if (fromPicker) setPickerError(String(error));
        else setLazerError(String(error));
      }
    } finally {
      if (request === lazerRequest.current) setOpeningLazer(false);
    }
  }

  function openPicker() {
    setPickerError(null);
    setMapsetNotice(null);
    setModal("mapsets");
  }

  async function showFolder() {
    if (!selected) return;
    setFolderError(null);
    try {
      await revealMapsetFile(selected.path);
    } catch (err) {
      setFolderError(String(err));
    }
  }

  const spinning = checking || checkingMap || applying;
  const activity = applying ? t("app.updating") : openingLazer ? t("app.openingLazer")
    : editorNoticeUntil !== null ? t("app.sendingTimestamp") : null;
  const lazerBeatmap = lazer?.beatmap;
  const lazerStatus = lazer?.activity && lazerBeatmap
    ? `Lazer · ${t(LAZER_ACTIVITY[lazer.activity])}${lazerBeatmap.id <= 0 ? ` ${t("lazer.lastReported")}` : ""} · ${lazerBeatmap.name}`
    : null;
  const beatmapId = lazerBeatmap?.id ?? 0;
  const setId = lazerBeatmap?.setId ?? 0;
  const canInspectLazer = inTauri && Boolean(lazerStatus) && beatmapId > 0 && setId > 0;
  const lazerSetup = !songs && inTauri && (showLazer || lazerLibrary.path !== null);
  const inspectLabel = t("lazer.inspect");
  const inspectCurrent = () => { void inspectLazer({ beatmapId, setId }); };
  // Read by the Edit externally follow effect, which must not rerun on every view change.
  currentView.current = lazerInspection ? { lazer: lazerInspection.id } : selected ? { path: selected.path } : null;
  inspectLazerLatest.current = inspectLazer;
  lazerReturn.current = canInspectLazer ? { beatmapId, setId } : null;
  // While lazer has the set mounted, its editable copy is the one to open, not the read-only library.
  const canOpenLazerEdit = Boolean(lazerEdit) && (Boolean(lazerInspection) || selected?.path !== lazerEditPath);
  const openLazerEditLabel = t("lazer.openEdit");
  const openLazerEdit = () => { if (lazerEditPath) selectMapset(lazerEditPath); };
  const returnNotice = pending && (!auto || manualSelection) ? pending : null;
  const workspace = lazerInspection ? { lazer: lazerInspection }
    : selected ? { dir: selected.path, revision: selected.revision } : null;
  const motion = dialogMotion(reducedMotion);
  const mapsetToolbar = (
    <Group gap={0} wrap="nowrap" className="mapset-toolbar" role="group" aria-label={t("app.mapsetActions")}>
      <Tooltip label={t("app.reload")}>
        <ActionIcon variant="subtle" className="toolbar-button" aria-label={t("app.reload")}
          disabled={spinning || (!songs && !selected)} aria-busy={spinning} onClick={() => refresh("manual")}>
          <IconReload size={16} className={spinning || reloadNotice ? "refresh-spinning" : undefined} />
        </ActionIcon>
      </Tooltip>
      <Tooltip label={t("app.openFolder")}>
        <ActionIcon variant="subtle" className="toolbar-button" aria-label={t("app.openFolder")} disabled={!selected} onClick={showFolder}>
          <IconFolderOpen size={16} />
        </ActionIcon>
      </Tooltip>
    </Group>
  );
  return (
    <AppShell className="workbench-shell" header={{ height: 40 }} padding={0}>
      <AppShell.Header className="workbench-header" px="sm">
        <TitleBar activity={!modal && <IslandMorph>{activity ? (
            <IslandStatus activity={{ label: activity }} />
          ) : island ? (
            <IslandStatus activity={island} />
          ) : returnNotice ? (
            <MapsetSwitchNotice live={Boolean(liveMapset)} name={returnNotice.name} onGo={goToCurrent} />
          ) : lazerStatus && (canOpenLazerEdit ? (
            <div className="activity-island activity-switch">
              <button type="button" aria-label={openLazerEditLabel} aria-description={lazerStatus}
                title={`${lazerStatus} · ${openLazerEditLabel}`} onClick={openLazerEdit}>
                <IconFolderOpen size={14} aria-hidden />
                <span className="activity-label">{lazerStatus}</span>
              </button>
            </div>
          ) : canInspectLazer && !lazerEdit ? (
            <div className="activity-island activity-switch">
              <button type="button" aria-label={inspectLabel} aria-description={lazerStatus}
                title={`${lazerStatus} · ${t("lazer.openInDetection")}`} onClick={inspectCurrent}>
                <IconScan size={14} aria-hidden />
                <span className="activity-label">{lazerStatus}</span>
              </button>
            </div>
          ) : (
            <div className="activity-island activity-status" role="status" aria-label={t("lazer.activeBeatmap")} title={lazerStatus}>
              <IconBroadcast size={13} aria-hidden />
              <span className="activity-label">{lazerStatus}</span>
            </div>
          ))}</IslandMorph>}
          tools={<>
            {!workspace && mapsetToolbar}
            {canInspectLazer && returnNotice && !activity && !modal && (
              <Tooltip label={inspectLabel}>
                <ActionIcon variant="subtle" className="toolbar-button" aria-label={inspectLabel}
                  aria-description={lazerStatus ?? undefined} onClick={inspectCurrent}>
                  <IconScan size={16} />
                </ActionIcon>
              </Tooltip>
            )}
          </>}
          canBack={history.index > 0} canForward={history.index + 1 < history.paths.length} writing={applying}
          onBack={() => navigateMapsetHistory(-1)} onForward={() => navigateMapsetHistory(1)}
          onAbout={() => setModal("about")} onSettings={() => setModal("settings")} onError={setWindowError} />
      </AppShell.Header>

      <Modal opened={modal === "about"} centered onClose={() => setModal(null)} title={t("about.title")}
        classNames={{ content: "workbench-modal" }} transitionProps={motion}>
        <AboutLinks />
      </Modal>

      <Modal opened={modal === "settings"} centered onClose={() => setModal(null)} title={t("settings.title")}
        classNames={{ content: "workbench-modal" }} transitionProps={motion}>
        <Settings desktop={inTauri} auto={auto} onAuto={changeAuto} showLazer={showLazer} onShowLazer={changeLazer}
          lazerConnected={Boolean(lazer)}
          stable={{
            path: songs ?? localStorage.getItem(SONGS_KEY), error: settingsError, busy: checking || applying,
            onFind: () => { void findSongs(); }, onChoose: () => { void chooseSongs(); },
          }}
          lazer={{
            ...lazerLibrary, error: lazerLibrary.error, busy: openingLazer,
            onFind: () => { void findLazerFolder(); }, onChoose: () => { void chooseLazerFolder(); },
          }} />
      </Modal>

      <Modal opened={modal === "mapsets"} keepMounted centered size={520} onClose={() => setModal(null)} title={t("picker.title")}
        closeOnEscape={!openingLazer} closeOnClickOutside={!openingLazer}
        closeButtonProps={{ "aria-label": t("picker.close"), disabled: openingLazer }}
        classNames={{ content: "workbench-modal mapset-picker-modal" }}
        overlayProps={{ backgroundOpacity: 0.22 }} transitionProps={{
          ...motion, enterDelay: reducedMotion ? 0 : 150, duration: reducedMotion ? 0 : 320,
          exitDuration: reducedMotion ? 0 : 185,
        }}>
        <MapsetList open={modal === "mapsets"} songs={songs} lazerFolder={lazerLibrary.path}
          mapsets={recent} edits={lazerEdits.folders} current={currentMapset} live={Boolean(liveMapset)}
          selected={lazerInspection ? null : selected?.path ?? null} selectedLazer={lazerInspection?.id ?? null}
          error={pickerError} busy={applying || openingLazer} openingLazer={openingLazer}
          onSelect={selectMapset} onSelectLazer={(localId) => { void inspectLazer({ localId }); }} onOpenFolder={chooseMapset} />
      </Modal>

      <AppShell.Main className="workbench-main" data-picker-open={modal === "mapsets" || undefined}>
        {scanError && <Text px="sm" pt="xs" size="xs" c="orange.3" role="status">{scanError}</Text>}
        {folderError && <Text px="sm" pt="xs" size="xs" c="dimmed" role="status">{folderError}</Text>}
        {windowError && <Text px="sm" pt="xs" size="xs" c="orange.3" role="status">{windowError}</Text>}
        {lazerError && <Text px="sm" pt="xs" size="xs" c="orange.3" role="alert">{lazerError}</Text>}
        {starting ? (
          <Center h="70vh"><Group gap="xs" role="status"><Loader size="sm" /><Text size="sm">{t("app.loadingSongs")}</Text></Group></Center>
        ) : workspace ? (
          <MapsetWorkspace key={lazerInspection ? `lazer-${lazerInspection.session}` : selected?.path} {...workspace} tab={tab} setTab={setTab}
            toolbar={lazerInspection ? <Tooltip label={t("lazer.closePreview")}>
              <ActionIcon variant="subtle" className="toolbar-button" aria-label={t("lazer.closePreview")} onClick={closeLazerMapset}>
                <IconX size={16} />
              </ActionIcon>
            </Tooltip> : mapsetToolbar}
            externalBusy={openingLazer || (!lazerInspection && checking)} pickerOpen={modal === "mapsets"}
            mapsetNotice={mapsetNotice} outsideSongs={Boolean(selected && !isMapsetInSongs(selected.path, songs) && !isLazerEditFolder(selected.path))}
            lazerEdit={Boolean(selected && isLazerEditFolder(selected.path))}
            onChooseMapset={openPicker} onLoadingChange={setCheckingMap}
            onOpenEditor={() => setEditorNoticeUntil(Date.now() + EDITOR_NOTICE_MS)}
            onWritingChange={(status) => {
              writeBusy.current = status === "writing";
              setApplying(writeBusy.current);
              if (status === "failed") setManualSelection(true);
            }}
            onWritten={() => refresh("written", selected?.path)} />
        ) : (
          <Center h="70vh" p="md">
            <Stack align="center" gap="xs">
              <Text c="dimmed">{songs
                ? checking ? t("app.scanning") : scanError ? t("app.willRetry") : t("app.noMapsets")
                : lazerLibrary.path ? t("app.lazerFound")
                  : lazerSetup ? t("app.lazerSetup")
                  : t("app.chooseSongs")}</Text>
              <Button variant="light" onClick={() => setModal("settings")}>
                {lazerSetup ? t("app.lazerSettings") : t("app.songsSettings")}
              </Button>
              <Button variant="subtle" size="xs" onClick={openPicker}>{t("app.browse")}</Button>
            </Stack>
          </Center>
        )}
      </AppShell.Main>
    </AppShell>
  );
}
