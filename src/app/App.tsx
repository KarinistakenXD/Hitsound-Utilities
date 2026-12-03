import { ActionIcon, Alert, AppShell, Button, Center, Group, Modal, Stack, Switch, Text, Title, Tooltip } from "@mantine/core";
import { useReducedMotion } from "@mantine/hooks";
import { IconFolderOpen, IconReload, IconSettings } from "@tabler/icons-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { MAPSET_REFRESH_MS, type MapsetSelection, type RefreshReason, selectRecentMapset } from "../core/mapset-selection";
import { defaultSongsFolder, type MapsetFolder, pickFolder, readMapset, recentMapsets, resolveSongsFolder, revealMapsetFile } from "./backend";
import { MapsetList } from "./MapsetList";
import { MapsetWorkspace } from "./MapsetWorkspace";
import "./workbench.css";

const SONGS_KEY = "songsFolder";
const AUTO_KEY = "autoDetectMapset";

export function App() {
  const reducedMotion = useReducedMotion();
  const [songs, setSongs] = useState<string | null>(null);
  const [recent, setRecent] = useState<MapsetFolder[]>([]);
  const [selected, setSelected] = useState<MapsetSelection | null>(null);
  const [tab, setTab] = useState<string | null>("copier");
  const [auto, setAuto] = useState(() => localStorage.getItem(AUTO_KEY) !== "false");
  const [modal, setModal] = useState<"mapsets" | "settings" | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [folderError, setFolderError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkingMap, setCheckingMap] = useState(false);
  const [applying, setApplying] = useState(false);
  const configured = useRef<string | null>(null);
  const scanBusy = useRef(false);
  const writeBusy = useRef(false);
  const manualVersion = useRef(0);
  const canAutoScan = useRef(true);
  const autoEnabled = useRef(auto);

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
      canAutoScan.current = true;
      localStorage.setItem(SONGS_KEY, valid);
      setSongs(valid);
      setRecent(list);
      setSelected(selectRecentMapset(null, list, "initial"));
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

  const refresh = useCallback(async (reason: RefreshReason) => {
    if (scanBusy.current || (writeBusy.current && reason !== "written")) return;
    if (reason === "auto" && (!canAutoScan.current || !autoEnabled.current)) return;
    const folder = configured.current;
    const version = manualVersion.current;
    scanBusy.current = true;
    setChecking(true);
    try {
      const list = folder ? await recentMapsets(folder) : [];
      canAutoScan.current = true;
      setSettingsError(null);
      setRecent(list);
      setSelected((current) => selectRecentMapset(
        current, list, reason === "auto" && (!autoEnabled.current || manualVersion.current !== version) ? "initial" : reason,
      ));
    } catch (err) {
      canAutoScan.current = false;
      setSettingsError(`Songs folder unavailable. Choose it again in Settings. ${String(err)}`);
      setModal("settings");
      if (reason === "manual") setSelected((current) => selectRecentMapset(current, [], reason));
    } finally {
      scanBusy.current = false;
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!auto || !songs) return;
    const timer = window.setInterval(() => { void refresh("auto"); }, MAPSET_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [auto, songs, refresh]);

  async function chooseSongs() {
    try {
      const picked = await pickFolder("Choose your osu!stable folder or its Songs folder");
      if (picked) await configureSongs(picked);
    } catch (err) {
      setSettingsError(String(err));
    }
  }

  function selectMapset(path: string) {
    if (writeBusy.current) return;
    manualVersion.current++;
    setSelected({ path, saved: recent.find((m) => m.path === path)?.saved ?? null, revision: 0 });
    setFolderError(null);
    setModal(null);
  }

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
    autoEnabled.current = value;
    setAuto(value);
    localStorage.setItem(AUTO_KEY, String(value));
  }

  function openPicker() {
    setPickerError(null);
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
  const motion = { transition: "pop", duration: reducedMotion ? 0 : 160 } as const;
  const mapsetToolbar = (
    <Group gap={0} wrap="nowrap" className="mapset-toolbar" role="group" aria-label="Mapset actions">
      <Tooltip label="Reload mapset">
        <ActionIcon variant="subtle" className="toolbar-button" aria-label="Reload mapset"
          disabled={spinning || (!songs && !selected)} aria-busy={spinning} onClick={() => refresh("manual")}>
          <IconReload size={16} className={spinning ? "refresh-spinning" : undefined} />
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
          <Group gap={6} wrap="nowrap">
            {!selected && mapsetToolbar}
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
          <Alert title="osu!stable only" color="blue">osu!lazer is not supported in this development build.</Alert>
          <div>
            <Text fw={600} size="sm">osu!stable Songs folder</Text>
            <Text size="xs" c="dimmed" style={{ overflowWrap: "anywhere" }}>{songs ?? "No Songs folder configured."}</Text>
          </div>
          {settingsError && <Text size="sm" c="red.3" role="alert">{settingsError}</Text>}
          <Button size="xs" w="fit-content" variant="default" leftSection={<IconFolderOpen size={16} />}
            disabled={checking || applying} onClick={chooseSongs}>Browse for osu!stable</Button>
          <Switch label="Auto-detect mapset" checked={auto} onChange={(event) => changeAuto(event.currentTarget.checked)}
            description="Follow the most recently saved mapset every 30 seconds." />
        </Stack>
      </Modal>

      <Modal opened={modal === "mapsets"} centered onClose={() => setModal(null)} title="Select a mapset"
        classNames={{ content: "workbench-modal" }} transitionProps={motion}>
        <Stack gap="sm">
          <Text size="sm" c="dimmed">
            {auto && songs
              ? "Auto-detection may replace a manual selection on the next 30-second refresh. Turn it off in Settings to keep your selection."
              : "Choose a recent mapset or browse to another folder."}
          </Text>
          <MapsetList mapsets={recent} selected={selected?.path ?? null} error={pickerError} busy={applying}
            onSelect={selectMapset} onOpenFolder={chooseMapset} />
        </Stack>
      </Modal>

      <AppShell.Main>
        {folderError && <Text px="sm" pt="xs" size="xs" c="dimmed" role="status">{folderError}</Text>}
        {selected ? (
          <MapsetWorkspace key={selected.path} dir={selected.path} revision={selected.revision} tab={tab} setTab={setTab} toolbar={mapsetToolbar}
            externalBusy={checking} onChooseMapset={openPicker} onLoadingChange={setCheckingMap}
            onWritingChange={(writing) => { writeBusy.current = writing; setApplying(writing); }}
            onWritten={() => refresh("written")} />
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
