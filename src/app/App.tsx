import { ActionIcon, AppShell, Button, Center, Group, Loader, Modal, SegmentedControl, Stack, Switch, Text, Title, Tooltip } from "@mantine/core";
import { useReducedMotion } from "@mantine/hooks";
import { IconBroadcast, IconFolderOpen, IconReload, IconScan, IconX } from "@tabler/icons-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { findEditorMapset, isMapsetInSongs, MAPSET_REFRESH_MS, type MapsetSelection, type RefreshReason, selectRecentMapset } from "../core/mapset-selection";
import { type MapsetHistory, recordMapsetVisit } from "../core/mapset-history";
import {
  defaultSongsFolder, inTauri, type LazerMapset, type LazerMapsetRequest, type MapsetFolder, openLazerMapset, pickFolder, readMapset, recentMapsets,
  resolveLazerLibrary, resolveSongsFolder, revealMapsetFile, toggleFullscreen,
} from "./backend";
import { type Language, LANGUAGES } from "./i18n";
import { useLanguage } from "./language";
import { useLazerFeed } from "./lazer-feed";
import { dialogMotion } from "./theme";
import { useMapsetFeed } from "./mapset-feed";
import { MapsetList } from "./MapsetList";
import { MapsetSwitchNotice } from "./MapsetSwitchNotice";
import { MapsetWorkspace } from "./MapsetWorkspace";
import { useStableEditor } from "./stable-editor";
import { streamCompanionFeed } from "./stream-companion";
import { AboutLinks, TitleBar } from "./TitleBar";
import { tosuFeed } from "./tosu";
import "./workbench.css";

const SONGS_KEY = "songsFolder";
const AUTO_KEY = "autoDetectMapset";
const LAZER_KEY = "showLazerBeatmap";
const LAZER_FOLDER_KEY = "lazerDataFolder";
const EDITOR_NOTICE_MS = 2_000;
const RELOAD_NOTICE_MS = 800;

export function App() {
  const reducedMotion = useReducedMotion();
  const { language, setLanguage, t } = useLanguage();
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
  const editorMapset = useMemo(() => findEditorMapset(recent, editorFile), [recent, editorFile]);
  const companion = useMapsetFeed(navigator.userAgent.includes("Windows") ? songs : null, streamCompanionFeed);
  const tosu = useMapsetFeed(songs, tosuFeed);
  const streamCompanionFolder = companion === lastEditorFeeds?.companion ? null : companion?.name ?? null;
  const tosuFolder = tosu === lastEditorFeeds?.tosu ? null : tosu?.name ?? null;
  const companionMapset = streamCompanionFolder
    ? recent.find(({ name }) => name.toLowerCase() === streamCompanionFolder.toLowerCase())
    : undefined;
  const tosuMapset = recent.find(({ name }) => name === tosuFolder);
  const liveMapset = editorFile ? editorMapset : companionMapset ?? tosuMapset ?? null;
  const currentMapset = liveMapset ?? (editorFile || lastEditorFeeds ? null : latestSaved);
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
        initialError = `Could not scan Songs. Retrying in the background. ${String(error)}`;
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
      setScanError(`Songs folder unavailable. Retrying in the background. ${String(err)}`);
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

  async function chooseSongs() {
    try {
      const picked = await pickFolder("Choose your osu!stable folder or its Songs folder");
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
    openMapset(path, recent.find((mapset) => mapset.path === path)?.saved ?? null);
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
    if (editorNoticeUntil === null) return;
    const timer = window.setTimeout(() => setEditorNoticeUntil(null), Math.max(0, editorNoticeUntil - Date.now()));
    return () => window.clearTimeout(timer);
  }, [editorNoticeUntil]);

  async function chooseMapset() {
    setPickerError(null);
    try {
      const picked = await pickFolder("Select a mapset folder");
      if (!picked) return;
      const mapset = await readMapset(picked);
      if (!mapset.osu.length) throw new Error("That folder has no .osu difficulties.");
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
      const path = await pickFolder("Choose the osu!lazer data folder");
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

  async function changeFullscreen() {
    setWindowError(null);
    try {
      await toggleFullscreen();
    } catch (err) {
      setWindowError(String(err));
    }
  }

  const spinning = checking || checkingMap || applying;
  const activity = applying ? "Updating hitsounds…" : openingLazer ? "Opening osu!lazer mapset…"
    : editorNoticeUntil !== null ? "Sending timestamp to osu!…" : null;
  const lazerBeatmap = lazer?.beatmap;
  const lazerStatus = lazer?.activity && lazerBeatmap
    ? `Lazer · ${lazer.activity}${lazerBeatmap.id <= 0 ? " (last reported)" : ""} · ${lazerBeatmap.name}`
    : null;
  const beatmapId = lazerBeatmap?.id ?? 0;
  const setId = lazerBeatmap?.setId ?? 0;
  const canInspectLazer = inTauri && Boolean(lazerStatus) && beatmapId > 0 && setId > 0;
  const lazerSetup = !songs && inTauri && (showLazer || lazerLibrary.path !== null);
  const inspectLabel = "Open current osu!lazer mapset in Detection";
  const inspectCurrent = () => { void inspectLazer({ beatmapId, setId }); };
  const returnNotice = pending && (!auto || manualSelection) ? pending : null;
  const workspace = lazerInspection ? { lazer: lazerInspection }
    : selected ? { dir: selected.path, revision: selected.revision } : null;
  const motion = dialogMotion(reducedMotion);
  const mapsetToolbar = (
    <Group gap={0} wrap="nowrap" className="mapset-toolbar" role="group" aria-label="Mapset actions">
      <Tooltip label="Reload mapset">
        <ActionIcon variant="subtle" className="toolbar-button" aria-label="Reload mapset"
          disabled={spinning || (!songs && !selected)} aria-busy={spinning} onClick={() => refresh("manual")}>
          <IconReload size={16} className={spinning || reloadNotice ? "refresh-spinning" : undefined} />
        </ActionIcon>
      </Tooltip>
      <Tooltip label="Open mapset folder">
        <ActionIcon variant="subtle" className="toolbar-button" aria-label="Open mapset folder" disabled={!selected} onClick={showFolder}>
          <IconFolderOpen size={16} />
        </ActionIcon>
      </Tooltip>
    </Group>
  );
  return (
    <AppShell className="workbench-shell" header={{ height: 40 }} padding={0}>
      <AppShell.Header className="workbench-header" px="sm">
        <TitleBar activity={!modal && (activity ? (
            <div className="activity-island activity-status" role="status">
              <IconReload className="refresh-spinning" size={13} aria-hidden />
              <span className="activity-label">{activity}</span>
            </div>
          ) : returnNotice ? (
            <MapsetSwitchNotice live={Boolean(liveMapset)} name={returnNotice.name} onGo={goToCurrent} />
          ) : lazerStatus && (canInspectLazer ? (
            <div className="activity-island activity-switch">
              <button type="button" aria-label={inspectLabel} aria-description={lazerStatus}
                title={`${lazerStatus} · Open in Detection`} onClick={inspectCurrent}>
                <IconScan size={14} aria-hidden />
                <span className="activity-label">{lazerStatus}</span>
              </button>
            </div>
          ) : (
            <div className="activity-island activity-status" role="status" aria-label="osu!lazer active beatmap" title={lazerStatus}>
              <IconBroadcast size={13} aria-hidden />
              <span className="activity-label">{lazerStatus}</span>
            </div>
          )))}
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

      <Modal opened={modal === "about"} centered onClose={() => setModal(null)} title="About Hitsound Utilities"
        classNames={{ content: "workbench-modal" }} transitionProps={motion}>
        <AboutLinks />
      </Modal>

      <Modal opened={modal === "settings"} centered onClose={() => setModal(null)} title="Settings"
        classNames={{ content: "workbench-modal" }} transitionProps={motion}>
        <Stack gap="md">
          <Stack gap={5}>
            <Text fw={600} size="sm" id="language-label">{t("settings.language")}</Text>
            <SegmentedControl<Language> size="xs" w="fit-content" aria-labelledby="language-label" value={language}
              data={(Object.keys(LANGUAGES) as Language[]).map((value) => ({ value, label: <span lang={LANGUAGES[value].lang}>{LANGUAGES[value].name}</span> }))}
              onChange={setLanguage} />
          </Stack>
          <div>
            <Text fw={600} size="sm">osu!stable Songs folder</Text>
            <Text size="xs" c="dimmed" style={{ overflowWrap: "anywhere" }}>{songs ?? localStorage.getItem(SONGS_KEY) ?? "No Songs folder configured."}</Text>
          </div>
          {settingsError && <Text size="sm" c="red.3" role="alert">{settingsError}</Text>}
          <Button size="xs" w="fit-content" variant="default" leftSection={<IconFolderOpen size={16} />}
            disabled={checking || applying} onClick={chooseSongs}>Browse for osu!stable</Button>
          <Switch label="Auto-detect mapset" checked={auto} onChange={(event) => changeAuto(event.currentTarget.checked)}
            description="Follow the Windows osu!stable editor, StreamCompanion or tosu. Recent saves can guide selection until an editor map is detected." />
          <Stack gap={4}>
            <Switch label="Show active osu!lazer beatmap" checked={showLazer} onChange={(event) => changeLazer(event.currentTarget.checked)}
              description={<>Start lazer with <code>OSU_WEBSOCKET_SERVER=1</code> to show its current difficulty.</>} />
            {showLazer && <Text size="xs" c="dimmed" role="status">
              {lazer ? "Connected to osu!lazer." : "Waiting for osu!lazer…"}
            </Text>}
            {inTauri && (
              <Stack gap={5}>
                <Text fw={600} size="sm">osu!lazer data folder</Text>
                <Text size="xs" c="dimmed" style={{ overflowWrap: "anywhere" }}>
                  {lazerLibrary.checking ? "Finding osu!lazer…" : lazerLibrary.path ?? lazerLibrary.error ?? "Find automatically"}
                </Text>
                {lazerLibrary.path && lazerLibrary.error && <Text size="xs" c="orange.3" role="status">{lazerLibrary.error}</Text>}
                <Group gap="xs">
                  <Button size="xs" variant="default" disabled={openingLazer || lazerLibrary.checking}
                    onClick={findLazerFolder}>Find osu!lazer</Button>
                  <Button size="xs" variant="default" leftSection={<IconFolderOpen size={16} />}
                    disabled={openingLazer || lazerLibrary.checking} onClick={chooseLazerFolder}>Choose lazer folder</Button>
                </Group>
              </Stack>
            )}
          </Stack>
          {inTauri && (
            <Button variant="default" size="xs" w="fit-content" onClick={changeFullscreen}>Toggle fullscreen</Button>
          )}
        </Stack>
      </Modal>

      <Modal opened={modal === "mapsets"} keepMounted centered size={520} onClose={() => setModal(null)} title="Select a mapset"
        closeOnEscape={!openingLazer} closeOnClickOutside={!openingLazer}
        closeButtonProps={{ "aria-label": "Close mapset picker", disabled: openingLazer }}
        classNames={{ content: "workbench-modal mapset-picker-modal" }}
        overlayProps={{ backgroundOpacity: 0.22 }} transitionProps={{
          ...motion, enterDelay: reducedMotion ? 0 : 150, duration: reducedMotion ? 0 : 320,
          exitDuration: reducedMotion ? 0 : 185,
        }}>
        <MapsetList open={modal === "mapsets"} songs={songs} lazerFolder={lazerLibrary.path}
          mapsets={recent} current={currentMapset} live={Boolean(liveMapset)}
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
          <Center h="70vh"><Group gap="xs" role="status"><Loader size="sm" /><Text size="sm">Loading Songs…</Text></Group></Center>
        ) : workspace ? (
          <MapsetWorkspace key={lazerInspection ? `lazer-${lazerInspection.session}` : selected?.path} {...workspace} tab={tab} setTab={setTab}
            toolbar={lazerInspection ? <Tooltip label="Close Detection preview">
              <ActionIcon variant="subtle" className="toolbar-button" aria-label="Close Detection preview" onClick={closeLazerMapset}>
                <IconX size={16} />
              </ActionIcon>
            </Tooltip> : mapsetToolbar}
            externalBusy={openingLazer || (!lazerInspection && checking)} pickerOpen={modal === "mapsets"}
            mapsetNotice={mapsetNotice} outsideSongs={Boolean(selected && !isMapsetInSongs(selected.path, songs))}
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
                ? checking ? "Scanning Songs…" : scanError ? "The mapset list will retry automatically." : "No mapsets found in this Songs folder."
                : lazerLibrary.path ? "osu!lazer library found. Search for a beatmap in Mapsets."
                  : lazerSetup ? "Open the current osu!lazer difficulty from the title bar."
                  : "Choose your osu!stable Songs folder to start."}</Text>
              <Button variant="light" onClick={() => setModal("settings")}>
                {lazerSetup ? "osu!lazer settings" : "Songs folder settings"}
              </Button>
              <Button variant="subtle" size="xs" onClick={openPicker}>Browse for a mapset</Button>
            </Stack>
          </Center>
        )}
      </AppShell.Main>
    </AppShell>
  );
}
