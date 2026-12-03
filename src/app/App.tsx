import { ActionIcon, Alert, AppShell, Button, Center, Group, Modal, Stack, Switch, Text, Title, Tooltip } from "@mantine/core";
import { useReducedMotion } from "@mantine/hooks";
import { IconFolderOpen, IconMaximize, IconReload, IconSettings } from "@tabler/icons-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { isMapsetInSongs, MAPSET_REFRESH_MS, type MapsetSelection, type RefreshReason, selectRecentMapset } from "../core/mapset-selection";
import {
  defaultSongsFolder, inTauri, type MapsetFolder, pickFolder, readMapset, recentMapsets,
  resolveSongsFolder, revealMapsetFile, toggleFullscreen,
} from "./backend";
import { MapsetList } from "./MapsetList";
import { MapsetSwitchNotice } from "./MapsetSwitchNotice";
import { MapsetWorkspace } from "./MapsetWorkspace";
import { useTosuMapset } from "./tosu";
import "./workbench.css";

const SONGS_KEY = "songsFolder";
const AUTO_KEY = "autoDetectMapset";
const EDITOR_NOTICE_MS = 2_000;
const RELOAD_NOTICE_MS = 800;
const PICKER_TRANSITION = {
  in: { opacity: 1, transform: "translateY(0) scale(1)" },
  out: { opacity: 0, transform: "translateY(-23px) scale(.985)" },
  common: { transformOrigin: "center top" },
  transitionProperty: "transform, opacity",
} as const;

export function App() {
  const reducedMotion = useReducedMotion();
  const [songs, setSongs] = useState<string | null>(null);
  const [recent, setRecent] = useState<MapsetFolder[]>([]);
  const [latestSaved, setLatestSaved] = useState<MapsetFolder | null>(null);
  const [selected, setSelected] = useState<MapsetSelection | null>(null);
  const [tab, setTab] = useState<string | null>("copier");
  const [auto, setAuto] = useState(() => localStorage.getItem(AUTO_KEY) !== "false");
  const [modal, setModal] = useState<"mapsets" | "settings" | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkingMap, setCheckingMap] = useState(false);
  const [reloadNotice, setReloadNotice] = useState(false);
  const [applying, setApplying] = useState(false);
  const [manualSelection, setManualSelection] = useState(false);
  const [editorNoticeUntil, setEditorNoticeUntil] = useState<number | null>(null);
  const [windowError, setWindowError] = useState<string | null>(null);
  const [mapsetNotice, setMapsetNotice] = useState<"new" | "changed" | null>(null);
  const configured = useRef<string | null>(null);
  const scanBusy = useRef(false);
  const writeBusy = useRef(false);
  const observed = useRef<MapsetFolder[]>([]);
  const lastSelection = useRef<MapsetSelection | null>(null);
  const lastCurrentPath = useRef<string | null>(null);
  const internalSaves = useRef(new Map<string, { saved: number; previous: number }>());
  const liveFolder = useTosuMapset(songs);
  const liveMapset = recent.find(({ name }) => name === liveFolder) ?? null;
  const currentMapset = liveMapset ?? latestSaved;
  const currentPath = currentMapset?.path ?? null;

  const configureSongs = useCallback(async (path: string | null) => {
    if (!path) {
      setModal("settings");
      return;
    }
    if (scanBusy.current || writeBusy.current) return;
    scanBusy.current = true;
    setChecking(true);
    setSettingsError(null);
    try {
      const valid = await resolveSongsFolder(path);
      const list = await recentMapsets(valid);
      configured.current = valid;
      observed.current = list;
      lastCurrentPath.current = list[0]?.path ?? null;
      internalSaves.current.clear();
      localStorage.setItem(SONGS_KEY, valid);
      setSongs(valid);
      setRecent(list);
      setLatestSaved(list[0] ?? null);
      setScanError(null);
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
  }, []);

  useEffect(() => {
    const saved = localStorage.getItem(SONGS_KEY);
    if (saved) {
      void configureSongs(saved);
    } else {
      void defaultSongsFolder().then(configureSongs).catch(() => setModal("settings"));
    }
  }, [configureSongs]);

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
    if (liveFolder && !liveMapset) void refresh("scan");
  }, [liveFolder, liveMapset, refresh]);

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
    setSelected((selection) => selection?.path === path ? selection : { path, saved, revision: 0 });
    setFolderError(null);
    setModal(null);
  }, []);

  function selectMapset(path: string) {
    if (writeBusy.current) return;
    openMapset(path, recent.find((mapset) => mapset.path === path)?.saved ?? null);
    setManualSelection(path !== currentMapset?.path);
  }

  const pending = currentMapset && selected && currentMapset.path !== selected.path ? currentMapset : null;
  const goToCurrent = useCallback(() => {
    if (!pending || writeBusy.current) return;
    openMapset(pending.path, pending.saved);
    setManualSelection(false);
  }, [openMapset, pending]);

  useEffect(() => {
    if (pending && auto && !manualSelection && !modal && !applying && (liveMapset || !checking)) {
      goToCurrent();
    }
  }, [pending, liveMapset, auto, manualSelection, modal, applying, checking, goToCurrent]);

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
  const activity = applying ? "Copying hitsounds…" : editorNoticeUntil !== null ? "Sending timestamp to osu!…" : null;
  const motion = { transition: "pop", duration: reducedMotion ? 0 : 160 } as const;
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
        <Group h="100%" justify="space-between" wrap="nowrap">
          <Title order={4} size="sm" fw={650}>Hitsound Utilities</Title>
          {!modal && (activity ? (
            <div className="activity-island activity-status" role="status">
              <IconReload className="refresh-spinning" size={13} aria-hidden />
              {activity}
            </div>
          ) : pending && (!auto || manualSelection) && (
            <MapsetSwitchNotice live={Boolean(liveMapset)} name={pending.name} onGo={goToCurrent} />
          ))}
          <Group gap={6} wrap="nowrap">
            {!selected && mapsetToolbar}
            {inTauri && (
              <Tooltip label="Toggle fullscreen">
                <ActionIcon variant="subtle" className="toolbar-button" aria-label="Toggle fullscreen" onClick={changeFullscreen}>
                  <IconMaximize size={16} />
                </ActionIcon>
              </Tooltip>
            )}
            <Tooltip label="Settings">
              <ActionIcon variant="subtle" className="toolbar-button" aria-label="Settings" onClick={() => setModal("settings")}>
                <IconSettings size={16} />
              </ActionIcon>
            </Tooltip>
          </Group>
        </Group>
      </AppShell.Header>

      <Modal opened={modal === "settings"} centered onClose={() => setModal(null)} title="Settings"
        classNames={{ content: "workbench-modal" }} transitionProps={motion}>
        <Stack gap="md">
          <Alert title="osu!stable Songs folder">Direct osu!lazer support is planned for investigation.</Alert>
          <div>
            <Text fw={600} size="sm">osu!stable Songs folder</Text>
            <Text size="xs" c="dimmed" style={{ overflowWrap: "anywhere" }}>{songs ?? "No Songs folder configured."}</Text>
          </div>
          {settingsError && <Text size="sm" c="red.3" role="alert">{settingsError}</Text>}
          <Button size="xs" w="fit-content" variant="default" leftSection={<IconFolderOpen size={16} />}
            disabled={checking || applying} onClick={chooseSongs}>Browse for osu!stable</Button>
          <Switch label="Auto-detect mapset" checked={auto} onChange={(event) => changeAuto(event.currentTarget.checked)}
            description="Follow osu! through tosu, or fall back to the latest saved mapset." />
        </Stack>
      </Modal>

      <Modal opened={modal === "mapsets"} centered size={520} onClose={() => setModal(null)} title="Select a mapset"
        closeButtonProps={{ "aria-label": "Close mapset picker" }}
        classNames={{ content: "workbench-modal mapset-picker-modal" }}
        overlayProps={{ backgroundOpacity: 0.22 }} transitionProps={{
          transition: PICKER_TRANSITION, enterDelay: reducedMotion ? 0 : 155, duration: reducedMotion ? 0 : 300,
          timingFunction: "cubic-bezier(.2, .78, .25, 1)",
        }}>
        <MapsetList songs={songs} mapsets={recent} current={currentMapset} live={Boolean(liveMapset)}
          selected={selected?.path ?? null} error={pickerError} busy={applying}
          onSelect={selectMapset} onOpenFolder={chooseMapset} />
      </Modal>

      <AppShell.Main>
        {scanError && <Text px="sm" pt="xs" size="xs" c="orange.3" role="status">{scanError}</Text>}
        {folderError && <Text px="sm" pt="xs" size="xs" c="dimmed" role="status">{folderError}</Text>}
        {windowError && <Text px="sm" pt="xs" size="xs" c="orange.3" role="status">{windowError}</Text>}
        {selected ? (
          <MapsetWorkspace key={selected.path} dir={selected.path} revision={selected.revision} tab={tab} setTab={setTab} toolbar={mapsetToolbar}
            externalBusy={checking} pickerOpen={modal === "mapsets"}
            mapsetNotice={mapsetNotice} outsideSongs={!isMapsetInSongs(selected.path, songs)}
            onChooseMapset={openPicker} onLoadingChange={setCheckingMap}
            onOpenEditor={() => setEditorNoticeUntil(Date.now() + EDITOR_NOTICE_MS)}
            onWritingChange={(status) => {
              writeBusy.current = status === "writing";
              setApplying(writeBusy.current);
              if (status === "failed") setManualSelection(true);
            }}
            onWritten={() => refresh("written", selected.path)} />
        ) : (
          <Center h="70vh" p="md">
            <Stack align="center" gap="xs">
              <Text c="dimmed">{songs ? "No mapsets found in this Songs folder." : "Choose your osu!stable Songs folder to start."}</Text>
              <Button variant="light" onClick={() => setModal("settings")}>Songs folder settings</Button>
              <Button variant="subtle" size="xs" onClick={openPicker}>Browse for a mapset</Button>
            </Stack>
          </Center>
        )}
      </AppShell.Main>
    </AppShell>
  );
}
