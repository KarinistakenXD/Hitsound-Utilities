import { Alert, Button, Group, Loader, Stack, Tabs, Text, Title } from "@mantine/core";
import { IconArrowsDiagonalMinimize2, IconDeviceFloppy, IconFolders, IconScan } from "@tabler/icons-react";
import { type PointerEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { modeOf } from "../core/beatmap";
import { type Difficulty, loadDifficulties } from "../core/mapset";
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
import { Optimize } from "./Optimize";
import { removeSampleDelay } from "./sample-audio";
import type { SampleDelayResolution } from "./SampleDelay";

// The held tab pill's width scale in workbench.css.
const HELD_GROW = 1.08;

// Tool tabs in strip order; the Mapsets trigger takes the slot after the last one.
const TOOL_TABS = ["copier", "detective", "optimize"];

type Source = { dir: string; revision: number; lazer?: undefined }
  | { lazer: LazerMapset; dir?: undefined; revision?: undefined };

export function MapsetWorkspace({
  dir, revision, lazer, tab, setTab, toolbar, externalBusy, pickerOpen, mapsetNotice, outsideSongs,
  onChooseMapset, onOpenEditor, onLoadingChange, onWritingChange, onWritten,
}: Source & {
  tab: string | null;
  setTab: (value: string | null) => void;
  toolbar: ReactNode;
  externalBusy: boolean;
  pickerOpen: boolean;
  mapsetNotice: "new" | "changed" | null;
  outsideSongs: boolean;
  onChooseMapset: () => void;
  onOpenEditor: () => void;
  onLoadingChange: (loading: boolean) => void;
  onWritingChange: (status: "writing" | "finished" | "failed") => void;
  onWritten: () => Promise<void>;
}) {
  const { t, tn } = useLanguage();
  const [data, setData] = useState<{ diffs: Difficulty[]; files: string[] } | null>(null);
  const [selection, setSelection] = useState<{ value: CopySelection; revision: number }>();
  const [bouncingTab, setBouncingTab] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tabDrag = useRef<{ pointerId: number; startX: number; offset: number; width: number } | null>(null);
  const readId = useRef(0);
  const reload = useCallback(async () => {
    const id = ++readId.current;
    setLoading(true);
    onLoadingChange(true);
    setError(null);
    try {
      const mapset = lazer ?? await readMapset(dir);
      if (id !== readId.current) return;
      const diffs = loadDifficulties(mapset.osu).sort((a, b) => a.map.hitObjects.length - b.map.hitObjects.length);
      setData({ diffs, files: mapset.files });
      void import("./stars").then(({ rateDifficulties }) => rateDifficulties(diffs)).then((rated) => {
        if (id === readId.current) setData({ diffs: rated, files: mapset.files });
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
    if (!dir) throw new Error("Open an editable mapset folder before copying hitsounds.");
    return writeMapset(async () => {
      await writeDifficulties(dir, files);
      await reload();
      await onWritten();
    });
  }

  async function resolveSampleDelays(files: string[]) {
    if (!dir) throw new Error("Open an editable mapset folder before resolving a sample delay.");
    return writeMapset(async () => {
      const result: SampleDelayResolution = { resolved: [], failed: [] };
      for (const file of files) {
        try {
          const original = await readMapsetMedia(dir, file);
          const replacement = await removeSampleDelay(file, original);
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
    return <Stack p="sm" gap="xs">{toolbar}<Alert color="red" title={t("mapset.readFailed")}>{error} <Button onClick={reload}>{t("mapset.retry")}</Button></Alert></Stack>;
  }
  if (!data) return <Group p="sm">{toolbar}<Loader size="sm" aria-label={t("mapset.reading")} /></Group>;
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
      <Tabs value={tab} onChange={switchTab} keepMountedMode="display-none" variant="unstyled">
        <Group className="workbench-tab-strip" gap={0} wrap="nowrap">
          <div className="workbench-nav" data-tab={pickerOpen ? "mapsets" : tab}
            onPointerDown={startTabDrag} onPointerMove={moveTabDrag} onPointerUp={endTabDrag}
            onPointerCancel={endTabDrag} onLostPointerCapture={endTabDrag}>
            <Tabs.List className="workbench-tabs" aria-label={t("tabs.label")}>
              <Tabs.Tab className="workbench-tab" value="copier" data-bounce={bouncingTab === "copier" || undefined}
                leftSection={<IconDeviceFloppy className="workbench-tab-icon" size={15} aria-hidden />}>{t("tabs.copier")}</Tabs.Tab>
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
          <Copier
            key={selection?.revision ?? 0}
            loaded={data}
            preset={selection?.value}
            busy={busy}
            writing={writing}
            onOpenEditor={onOpenEditor}
            onApply={applyCopy}
          />
        </Tabs.Panel>
        <Tabs.Panel value="detective" p="sm" className={tab === "detective" ? "panel-enter" : undefined}>
          <Detective dir={dir} active={tab === "detective"} loaded={data} busy={busy}
            onOpenEditor={onOpenEditor} onResolve={reviewCopy} onResolveDelay={inTauri ? resolveSampleDelays : undefined} />
        </Tabs.Panel>
        <Tabs.Panel value="optimize" p="sm" className={tab === "optimize" ? "panel-enter" : undefined}>
          <Optimize dir={dir} active={tab === "optimize"} loaded={data} />
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}
