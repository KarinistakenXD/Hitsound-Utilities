import { Alert, Button, Group, Skeleton, Stack, Tabs, Text, Title, Tooltip } from "@mantine/core";
import { IconArrowsDiagonalMinimize2, IconDeviceFloppy, IconFolders, IconScan } from "@tabler/icons-react";
import { type PointerEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { modeOf } from "../core/beatmap";
import { copyBlocker, type Difficulty, loadDifficulties } from "../core/mapset";
import { mapsetWebId } from "../core/mapset-web-id";
import { type DifficultyWrite, inTauri, type LazerMapset, readLazerMedia, readMapset, readMapsetMedia, writeDifficulties, writeTrimmedSample } from "./backend";
import { type CopySelection, Copier } from "./Copier";
import { Detective } from "./Detective";
import { MapsetModeIcons } from "./DifficultyLabel";
import { coverFile, MapsetCover } from "./MapsetCover";
import { useLanguage } from "./language";
import { MapsetStatus } from "./MapsetStatus";
import { MapperLink } from "./MapperLink";
import { clearLight, lightUnderPill, squeezedEdges, squeezeFor } from "./DragSegmented";
import { useIslandActivity } from "./island-state";
import { Optimize } from "./Optimize";
import { applySampleChanges, type SampleChange } from "./optimize-apply";
import { removeSampleDelay } from "./sample-audio";
import type { SampleCut, SampleDelayResolution } from "./SampleDelay";

// The held tab pill's width scale in workbench.css.
const HELD_GROW = 1.08;

// Tool tabs in strip order; the Mapsets trigger takes the slot after the last one.
const TOOL_TABS = ["copier", "detective", "optimize"];

// Set when a mapset with nothing to copy moved the view off Copy Hitsound, so the next
// mapset that can copy moves it back. Shared because each mapset gets a fresh workspace.
let leftCopyForDetection = false;

type Source = { dir: string; revision: number; lazer?: undefined }
  | { lazer: LazerMapset; dir?: undefined; revision?: undefined };

export function MapsetWorkspace({
  dir, revision, lazer, tab, setTab, toolbar, externalBusy, pickerOpen, mapsetNotice, outsideSongs, lazerEdit,
  onChooseMapset, onOpenEditor, onLoadingChange, onWritingChange, onWritten,
}: Source & {
  tab: string | null;
  setTab: (value: string | null) => void;
  toolbar: ReactNode;
  externalBusy: boolean;
  pickerOpen: boolean;
  mapsetNotice: "new" | "changed" | null;
  outsideSongs: boolean;
  /** The folder is lazer's Edit externally copy, which needs Finish in lazer to count. */
  lazerEdit?: boolean;
  onChooseMapset: () => void;
  onOpenEditor: () => void;
  onLoadingChange: (loading: boolean) => void;
  onWritingChange: (status: "writing" | "finished" | "failed") => void;
  onWritten: () => Promise<void>;
}) {
  const { t, tn } = useLanguage();
  const [data, setData] = useState<{ diffs: Difficulty[]; files: string[]; osb: { name: string; text: string }[] } | null>(null);
  const [selection, setSelection] = useState<{ value: CopySelection; revision: number }>();
  const [bouncingTab, setBouncingTab] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tabDrag = useRef<{ pointerId: number; startX: number; offset: number; width: number } | null>(null);
  const readId = useRef(0);
  // The first read of a mapset can take a moment on a large folder; reloads stay quiet.
  useIslandActivity("mapset", !data && !error ? { label: t("mapset.reading") } : null);
  const reload = useCallback(async () => {
    const id = ++readId.current;
    setLoading(true);
    onLoadingChange(true);
    setError(null);
    try {
      const mapset = lazer ?? await readMapset(dir);
      if (id !== readId.current) return;
      const diffs = loadDifficulties(mapset.osu).sort((a, b) => a.map.hitObjects.length - b.map.hitObjects.length);
      const osb = mapset.osb ?? [];
      setData({ diffs, files: mapset.files, osb });
      void import("./stars").then(({ rateDifficulties }) => rateDifficulties(diffs)).then((rated) => {
        if (id === readId.current) setData({ diffs: rated, files: mapset.files, osb });
      }).catch(() => {});
    } catch (err) {
      if (id === readId.current) setError(String(err));
    } finally {
      if (id === readId.current) {
        setLoading(false);
        onLoadingChange(false);
      }
    }
  }, [dir, lazer, onLoadingChange]);

  const readMedia = useMemo(() => lazer ? (name: string) => readLazerMedia(lazer.session, name) : undefined, [lazer]);

  // A single difficulty or no hitsounding anywhere leaves Copy Hitsound nothing to do.
  const blocker = useMemo(() => (data && !lazer ? copyBlocker(data.diffs.map(({ map }) => map)) : null), [data, lazer]);
  // Decide once per change in availability, so clicking the dimmed tab still shows the reason.
  const decidedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!data || lazer) return;
    const key = blocker ?? "open";
    if (decidedFor.current === key) return;
    decidedFor.current = key;
    if (blocker && tab === "copier") {
      leftCopyForDetection = true;
      setTab("detective");
    } else if (!blocker && leftCopyForDetection) {
      leftCopyForDetection = false;
      if (tab === "detective") setTab("copier");
    }
  }, [blocker, data, lazer, setTab, tab]);

  useEffect(() => {
    void reload();
    return () => {
      readId.current++;
      onLoadingChange(false);
    };
  }, [reload, revision, onLoadingChange]);

  function switchTab(value: string | null) {
    if (tab !== value) setBouncingTab(value);
    setTab(value);
  }

  const tabLabels = (nav: HTMLElement) => nav.querySelectorAll<HTMLElement>(".workbench-tab");

  function startTabDrag(event: PointerEvent<HTMLDivElement>) {
    if (pickerOpen || !event.isPrimary || event.button !== 0 || tabDrag.current) return;
    if (!(event.target instanceof Element) || !event.target.closest(".workbench-tab[data-active]")) return;
    const nav = event.currentTarget;
    const width = nav.getBoundingClientRect().width / (TOOL_TABS.length + 1);
    const offset = Math.max(0, TOOL_TABS.indexOf(tab ?? "")) * width;
    nav.setPointerCapture(event.pointerId);
    tabDrag.current = { pointerId: event.pointerId, startX: event.clientX, offset, width };
    nav.style.setProperty("--tab-drag-offset", `${offset}px`);
    lightUnderPill(nav, tabLabels(nav), ...squeezedEdges(offset, width, 1, undefined, HELD_GROW));
    nav.dataset.dragging = "";
  }

  function moveTabDrag(event: PointerEvent<HTMLDivElement>) {
    const drag = tabDrag.current;
    if (drag?.pointerId !== event.pointerId) return;
    const nav = event.currentTarget;
    const raw = drag.offset + event.clientX - drag.startX;
    const max = TOOL_TABS.length * drag.width;
    const left = Math.max(0, Math.min(max, raw));
    nav.style.setProperty("--tab-drag-offset", `${left}px`);
    // Past an end the pill stays pinned there and squashes, harder the further it is pulled.
    const over = raw < 0 ? -raw : raw > max ? raw - max : 0;
    const squeeze = squeezeFor(over);
    nav.style.setProperty("--tab-squeeze-x", String(squeeze));
    nav.style.setProperty("--tab-squeeze-y", String(1 + (1 - squeeze) * 0.45));
    const side = over ? (raw < 0 ? "start" : "end") : undefined;
    if (side) nav.dataset.squeeze = side;
    else delete nav.dataset.squeeze;
    lightUnderPill(nav, tabLabels(nav), ...squeezedEdges(left, drag.width, squeeze, side, HELD_GROW));
  }

  function endTabDrag(event: PointerEvent<HTMLDivElement>) {
    const drag = tabDrag.current;
    if (drag?.pointerId !== event.pointerId) return;
    tabDrag.current = null;
    delete event.currentTarget.dataset.dragging;
    delete event.currentTarget.dataset.squeeze;
    clearLight(tabLabels(event.currentTarget));
    for (const name of ["--tab-drag-offset", "--tab-squeeze-x", "--tab-squeeze-y"]) event.currentTarget.style.removeProperty(name);
    if (event.type === "pointerup" && !pickerOpen) {
      const offset = drag.offset + event.clientX - drag.startX;
      const slot = Math.round(offset / drag.width);
      if (slot >= TOOL_TABS.length) onChooseMapset();
      else switchTab(TOOL_TABS[Math.max(0, slot)]!);
    }
  }

  function reviewCopy(value: CopySelection) {
    setSelection((previous) => ({ value, revision: (previous?.revision ?? 0) + 1 }));
    switchTab("copier");
  }

  async function writeMapset<T>(write: () => Promise<T>, isComplete?: (result: T) => boolean) {
    setWriting(true);
    onWritingChange("writing");
    let status: "finished" | "failed" = "failed";
    try {
      const result = await write();
      status = isComplete?.(result) === false ? "failed" : "finished";
      return result;
    } finally {
      setWriting(false);
      onWritingChange(status);
    }
  }

  async function applyCopy(files: DifficultyWrite[]) {
    if (!dir) throw new Error(t("mapset.needFolder"));
    return writeMapset(async () => {
      await writeDifficulties(dir, files);
      await reload();
      await onWritten();
    });
  }

  async function applyOptimize(changes: SampleChange[], onProgress: (done: number, total: number) => void, deletions: string[]) {
    if (!dir || !data) throw new Error(t("mapset.needFolder"));
    const texts = [...data.diffs.map(({ file, text }) => ({ name: file, text })), ...data.osb];
    return writeMapset(async () => {
      const result = await applySampleChanges(dir, changes, texts, onProgress, deletions);
      await reload();
      await onWritten();
      return result;
    }, ({ failed }) => failed.length === 0);
  }

  async function resolveSampleDelays(cuts: SampleCut[]) {
    if (!dir) throw new Error(t("mapset.needFolder"));
    return writeMapset(async () => {
      const result: SampleDelayResolution = { resolved: [], failed: [] };
      for (const { file, cutFrame } of cuts) {
        try {
          const original = await readMapsetMedia(dir, file);
          const replacement = await removeSampleDelay(file, original, cutFrame);
          await writeTrimmedSample(dir, file, original, replacement);
          result.resolved.push(file);
        } catch (error) {
          result.failed.push({ file, message: error instanceof Error ? error.message : String(error) });
        }
      }
      return result;
    }, ({ failed }) => failed.length === 0);
  }

  if (error) {
    // The folder may be gone, such as after deleting the mapset, so another mapset is always one click away.
    return (
      <Stack p="sm" gap="xs">
        {toolbar}
        <Alert color="red" title={t("mapset.readFailed")}>
          <Stack gap="xs" align="flex-start">
            <Text size="sm" style={{ overflowWrap: "anywhere" }}>{error}</Text>
            <Group gap="xs">
              <Button size="xs" onClick={reload}>{t("mapset.retry")}</Button>
              <Button size="xs" variant="default" leftSection={<IconFolders size={15} />} onClick={onChooseMapset}>
                {t("mapset.chooseAnother")}
              </Button>
            </Group>
          </Stack>
        </Alert>
      </Stack>
    );
  }
  if (!data) {
    // Shaped like the page that is coming, so it settles in rather than popping up.
    return (
      <Stack gap={0} className="workspace-skeleton" role="status" aria-label={t("mapset.reading")}>
        <div className="workspace-skeleton-cover">
          <Skeleton height={22} width="46%" radius="sm" />
          <Skeleton height={12} width="28%" radius="sm" mt={8} />
          <Group gap={6} mt={12}>{toolbar}<Skeleton height={14} width={90} radius="sm" /></Group>
        </div>
        <Group gap={8} p="sm">
          {[120, 96, 96, 96].map((width, i) => <Skeleton key={i} height={30} width={width} radius="sm" />)}
        </Group>
        <Stack gap={8} px="sm">
          <Skeleton height={14} width="34%" radius="sm" />
          <Skeleton height={34} radius="sm" />
          <Skeleton height={140} radius="sm" />
        </Stack>
      </Stack>
    );
  }
  if (!data.diffs.length) return <Stack p="sm" gap="xs">{toolbar}<Text c="dimmed">{t("mapset.noDifficulties")}</Text></Stack>;

  const meta = data.diffs[0]!.map.metadata;
  const image = data.diffs.map(({ map }) => coverFile(map, data.files)).find(Boolean);
  const modes = [...new Set(data.diffs.map(({ map }) => modeOf(map)))];
  const busy = externalBusy || loading || writing;
  const eventNotice = mapsetNotice === "new" ? t("mapset.noticeNew")
    : mapsetNotice === "changed" ? t("mapset.noticeChanged") : null;
  const notice = [
    eventNotice,
    outsideSongs ? t("mapset.outsideSongs") : null,
  ].filter(Boolean).join(". ");
  const banner = (
      <section className="workbench-cover" aria-label={t("mapset.region")}>
        <MapsetCover dir={dir} name={image} revision={revision} pickerOpen={pickerOpen} readMedia={readMedia} />
        <div className="cover-copy">
          <Group gap={9} wrap="nowrap">
            <Title order={2} lineClamp={2}>{meta.get("TitleUnicode") || meta.get("Title") || t("mapset.untitled")}</Title>
            <MapsetModeIcons modes={modes} />
            <MapsetStatus {...mapsetWebId(data.diffs.map(({ map }) => map.metadata))} />
          </Group>
          <Text size="sm" lineClamp={1}>{meta.get("ArtistUnicode") || meta.get("Artist") || t("mapset.unknownArtist")}</Text>
          <MapperLink name={meta.get("Creator")} />
          <Group gap="xs" mt={6}>
            {toolbar}
            <Text size="xs" className="cover-count">{tn("mapset.difficulties", data.diffs.length)}</Text>
            {lazer && <Text size="xs" className="cover-count">{t("mapset.lazerReadOnly")}</Text>}
          </Group>
        </div>
      </section>
  );

  if (lazer) {
    return (
      <Stack gap={0}>
        {banner}
        <Group className="workbench-tab-strip" justify="space-between" px="sm" py={3}>
          <Text size="sm" fw={600} component="h2" m={0}>{t("tabs.detection")}</Text>
          <Button variant="subtle" size="compact-sm" leftSection={<IconFolders size={15} />} onClick={onChooseMapset}>
            {t("tabs.mapsets")}
          </Button>
        </Group>
        <Stack p="sm">
          <Detective active loaded={data} busy={busy} initialReference={lazer.reference ?? undefined} readMedia={readMedia} />
        </Stack>
      </Stack>
    );
  }

  return (
    <Stack gap={0}>
      {banner}
      {lazerEdit && (
        <Alert className="lazer-edit-note" color="pink" variant="light" radius={0} title={t("mapset.lazerEdit.title")}>
          {t("mapset.lazerEdit.body")}
        </Alert>
      )}
      <Tabs value={tab} onChange={switchTab} keepMountedMode="display-none" variant="unstyled">
        <Group className="workbench-tab-strip" gap={0} wrap="nowrap">
          <div className="workbench-nav" data-tab={pickerOpen ? "mapsets" : tab}
            onPointerDown={startTabDrag} onPointerMove={moveTabDrag} onPointerUp={endTabDrag}
            onPointerCancel={endTabDrag} onLostPointerCapture={endTabDrag}>
            <Tabs.List className="workbench-tabs" aria-label={t("tabs.label")}>
              <Tooltip label={blocker ? t(`copier.blocked.${blocker}`) : ""} disabled={!blocker} openDelay={300}>
                <Tabs.Tab className="workbench-tab" value="copier" data-bounce={bouncingTab === "copier" || undefined}
                  data-blocked={blocker || undefined}
                  leftSection={<IconDeviceFloppy className="workbench-tab-icon" size={15} aria-hidden />}>{t("tabs.copier")}</Tabs.Tab>
              </Tooltip>
              <Tabs.Tab className="workbench-tab" value="detective" data-bounce={bouncingTab === "detective" || undefined}
                leftSection={<IconScan className="workbench-tab-icon" size={15} aria-hidden />}>{t("tabs.detection")}</Tabs.Tab>
              <Tabs.Tab className="workbench-tab" value="optimize" data-bounce={bouncingTab === "optimize" || undefined}
                leftSection={<IconArrowsDiagonalMinimize2 className="workbench-tab-icon" size={15} aria-hidden />}>{t("tabs.optimize")}</Tabs.Tab>
            </Tabs.List>
            <button type="button" className="workbench-tab mapset-trigger" aria-haspopup="dialog"
              aria-expanded={pickerOpen} aria-description={notice || undefined} title={notice || undefined}
              data-notice={mapsetNotice ?? undefined} onClick={onChooseMapset}>
              <IconFolders key={mapsetNotice ?? "idle"} className="mapset-trigger-icon" size={15} aria-hidden />
              {t("tabs.mapsets")}
              {(mapsetNotice || outsideSongs) && (
                <span className="mapset-notice-dots" aria-hidden>
                  {mapsetNotice && <span className="mapset-notice-dot" />}
                  {outsideSongs && <span className="mapset-notice-dot mapset-location-dot" />}
                </span>
              )}
            </button>
          </div>
        </Group>
        <Tabs.Panel value="copier" p="sm" className={tab === "copier" ? "panel-enter" : undefined}>
          {blocker ? (
            <Stack align="flex-start" gap="xs" py="lg" px="xs" className="panel-enter">
              <Text fw={600}>{t(`copier.blocked.${blocker}`)}</Text>
              <Text size="sm" c="dimmed">{t("copier.blocked.hint")}</Text>
              <Button size="xs" variant="light" leftSection={<IconScan size={14} aria-hidden />} onClick={() => switchTab("detective")}>
                {t("copier.blocked.goDetection")}
              </Button>
            </Stack>
          ) : <Copier
            key={selection?.revision ?? 0}
            loaded={data}
            preset={selection?.value}
            busy={busy}
            writing={writing}
            onOpenEditor={onOpenEditor}
            onApply={applyCopy}
          />}
        </Tabs.Panel>
        <Tabs.Panel value="detective" p="sm" className={tab === "detective" ? "panel-enter" : undefined}>
          <Detective dir={dir} active={tab === "detective"} loaded={data} busy={busy}
            onOpenEditor={onOpenEditor} onResolve={reviewCopy} onResolveDelay={inTauri ? resolveSampleDelays : undefined} />
        </Tabs.Panel>
        <Tabs.Panel value="optimize" p="sm" className={tab === "optimize" ? "panel-enter" : undefined}>
          <Optimize dir={dir} active={tab === "optimize"} loaded={data} busy={busy}
            onApply={inTauri ? applyOptimize : undefined} />
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}
