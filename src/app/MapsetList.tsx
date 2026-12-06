import { Button, Group, NavLink, ScrollArea, SegmentedControl, Stack, Text, TextInput } from "@mantine/core";
import { IconFolderOpen, IconSearch } from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { type Mode, modeOf, parseBeatmap } from "../core/beatmap";
import { inTauri, type LazerCatalog, type LazerCatalogMapset, lazerEditFolders, listLazerMapsets, type MapsetFolder, mapsetHeaders, readLazerCover } from "./backend";
import { MapsetModeIcons, MODE_INFO, RulesetIcon } from "./DifficultyLabel";
import { ago } from "./format";
import { useLanguage } from "./language";
import { MapperLink } from "./MapperLink";
import { coverFile, MapsetCover } from "./MapsetCover";
import "./mapset-picker.css";

interface Props {
  open: boolean;
  songs: string | null;
  lazerFolder: string | null;
  mapsets: MapsetFolder[];
  current: MapsetFolder | null;
  live: boolean;
  selected: string | null;
  selectedLazer: string | null;
  error: string | null;
  busy: boolean;
  openingLazer: boolean;
  onSelect: (path: string) => void;
  onSelectLazer: (id: string) => void;
  onOpenFolder: () => void;
}

const PAGE_SIZE = 48;
type SourceFilter = "all" | "stable" | "lazer";
type MapsetPreview = ReturnType<typeof preview> | (LazerCatalogMapset & { source: "lazer"; image?: string });

function normalized(value: string) {
  return value.normalize("NFKC").toLowerCase();
}

function preview(mapset: MapsetFolder) {
  const modes = new Set<Mode>();
  const words = new Set([mapset.name]);
  let title: string | undefined;
  let artist: string | undefined;
  let mapper: string | undefined;
  let image: string | undefined;
  for (const header of mapset.headers ?? []) {
    const map = readHeader(header);
    const { metadata } = map;
    title ??= metadata.get("TitleUnicode") || metadata.get("Title");
    artist ??= metadata.get("ArtistUnicode") || metadata.get("Artist");
    mapper ??= metadata.get("Creator")?.trim() || undefined;
    image ??= coverFile(map, mapset.images ?? []);
    modes.add(modeOf(map));
    for (const key of ["Title", "TitleUnicode", "Artist", "ArtistUnicode", "Creator"]) {
      const value = metadata.get(key);
      if (value) words.add(value);
    }
  }
  return {
    source: "stable" as const,
    path: mapset.path,
    saved: mapset.saved,
    title: title ?? mapset.name,
    artist,
    mapper,
    image,
    modes: [...modes],
    search: normalized([...words].join(" ")),
  };
}

function readHeader(text: string) {
  return parseBeatmap(text.split(/\r?\n\[(?:TimingPoints|HitObjects)\]/i, 1)[0]!);
}

export function MapsetList({
  open, songs, lazerFolder, mapsets, current, live, selected, selectedLazer, error, busy, openingLazer,
  onSelect, onSelectLazer, onOpenFolder,
}: Props) {
  const { t } = useLanguage();
  // The indexing effect outlives a render, so it reads the current language through this.
  const text = useRef(t);
  text.current = t;
  // Sets open in lazer's Edit externally, looked up each time the picker opens.
  const [edits, setEdits] = useState<ReturnType<typeof preview>[]>([]);
  useEffect(() => {
    if (!open) return;
    let current = true;
    lazerEditFolders().then((found) => { if (current) setEdits(found.map(preview)); }, () => { if (current) setEdits([]); });
    return () => { current = false; };
  }, [open]);
  const catalogCache = useRef(new Map<string, ReturnType<typeof preview>>());
  const [catalog, setCatalog] = useState(catalogCache.current);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [lazerCatalog, setLazerCatalog] = useState<LazerCatalog | null>(null);
  const [lazerError, setLazerError] = useState<string | null>(null);
  const [loadingLazer, setLoadingLazer] = useState(false);
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<SourceFilter>("all");
  const [filters, setFilters] = useState<Mode[]>([]);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const viewport = useRef<HTMLDivElement>(null);
  const folderPaths = useMemo(() => JSON.stringify(mapsets.map(({ path, saved }) => [path, saved])), [mapsets]);
  useEffect(() => {
    catalogCache.current.clear();
    setCatalog(new Map());
  }, [songs]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSource("all");
    setFilters([]);
    setLimit(PAGE_SIZE);
    if (viewport.current) viewport.current.scrollTop = 0;
  }, [open]);

  useEffect(() => {
    if (!songs || !open) return;
    const library = songs;
    let mounted = true;
    const cache = catalogCache.current;
    const missing = mapsets.filter(({ path, saved }) => cache.get(path)?.saved !== saved);
    setCatalogError(null);
    setLoading(missing.length > 0);

    async function index() {
      let incomplete = false;
      try {
        for (let offset = 0; offset < missing.length; offset += PAGE_SIZE) {
          const batch = missing.slice(offset, offset + PAGE_SIZE);
          try {
            const list = await mapsetHeaders(library, batch.map(({ name }) => name));
            if (!mounted) return;
            for (const mapset of list) {
              if (mapset.headers?.length) cache.set(mapset.path, preview(mapset));
            }
            if (batch.some(({ path, saved }) => cache.get(path)?.saved !== saved)) incomplete = true;
            setCatalog(new Map(cache));
          } catch {
            if (!mounted) return;
            incomplete = true;
          }
        }
      } finally {
        if (mounted) {
          setLoading(false);
          if (incomplete) setCatalogError(text.current("picker.incomplete"));
        }
      }
    }
    void index();
    return () => { mounted = false; };
  }, [open, songs, folderPaths]);

  useEffect(() => {
    setLazerCatalog(null);
    setLazerError(null);
    setLoadingLazer(Boolean(open && lazerFolder));
    if (!open || !lazerFolder) return;
    let mounted = true;
    void listLazerMapsets(lazerFolder).then(
      (result) => { if (mounted) setLazerCatalog(result); },
      (error) => { if (mounted) setLazerError(String(error)); },
    ).finally(() => { if (mounted) setLoadingLazer(false); });
    return () => { mounted = false; };
  }, [open, lazerFolder]);

  const stableEntries = useMemo(() => mapsets.map((mapset) =>
    catalog.get(mapset.path) ?? preview(mapset)), [mapsets, catalog]);
  const lazerEntries = useMemo(() => (lazerCatalog?.mapsets ?? []).map((mapset) => ({
    ...mapset,
    source: "lazer" as const,
    image: mapset.coverHash ? mapset.id : undefined,
    search: normalized(mapset.search),
  })), [lazerCatalog]);
  const allEntries = useMemo(() => [...stableEntries, ...lazerEntries].sort((a, b) => b.saved - a.saved), [stableEntries, lazerEntries]);
  const loadLazerCover = useMemo(() => lazerCatalog
    ? (id: string) => readLazerCover(lazerCatalog.session, id)
    : undefined, [lazerCatalog]);
  const entries = source === "all" ? allEntries : source === "lazer" ? lazerEntries : stableEntries;
  const pinned = source !== "lazer" && current
    && (stableEntries.find(({ path }) => path === current.path) ?? preview(current));
  const terms = normalized(query).trim().split(/\s+/).filter(Boolean);
  const matches = entries.filter((entry) =>
    (entry.source === "lazer" || entry.path !== current?.path) && terms.every((term) => entry.search.includes(term))
      && (!filters.length || filters.some((mode) => entry.modes.includes(mode))));
  const indexing = (source !== "lazer" && loading) || (source !== "stable" && loadingLazer);
  const indexError = (source !== "stable" && lazerError) || (source !== "lazer" && catalogError);
  const status = openingLazer ? t("app.openingLazer") : indexing ? t("picker.indexing") : indexError;

  function resetResults() {
    setLimit(PAGE_SIZE);
    if (viewport.current) viewport.current.scrollTop = 0;
  }

  return (
    <Stack className="mapset-picker-layout" gap="xs">
      <TextInput type="search" placeholder={t("picker.search")} aria-label={t("picker.search")} data-autofocus
        leftSection={<IconSearch size={16} aria-hidden />} value={query}
        onChange={(event) => { setQuery(event.currentTarget.value); resetResults(); }} />
      <Group gap="xs" justify="space-between">
        <SegmentedControl<SourceFilter> size="xs" aria-label={t("picker.source")} value={source}
          data={[{ value: "all", label: t("picker.all") }, { value: "stable", label: "Stable" }, { value: "lazer", label: "Lazer" }]}
          onChange={(value) => { setSource(value); resetResults(); }} />
        <Group gap={5} role="group" aria-label={t("picker.modes")}>
          {MODE_INFO.map(({ mode, name }) => (
            <button type="button" key={mode} className="mapset-mode-filter" aria-label={name}
              aria-pressed={filters.includes(mode)} title={name}
              onClick={() => {
                setFilters((previous) => previous.includes(mode) ? previous.filter((value) => value !== mode) : [...previous, mode]);
                resetResults();
              }}>
              <RulesetIcon mode={mode} />
            </button>
          ))}
        </Group>
      </Group>
      {error && <Text size="sm" c="red.3" role="alert">{error}</Text>}
      {pinned && (
        <Stack gap={4}>
          <Text size="xs" className="mapset-current-label">{live ? t("picker.current") : t("picker.latest")}</Text>
          <MapsetCard mapset={pinned} active={pinned.path === selected} pinned busy={busy}
            showSource={source === "all"} onSelect={() => onSelect(pinned.path)} />
        </Stack>
      )}
      {edits.length > 0 && source !== "stable" && (
        <Stack gap={4}>
          <Text size="xs" className="mapset-current-label">{t("picker.lazerEdits")}</Text>
          {edits.map((mapset) => (
            <MapsetCard key={mapset.path} mapset={mapset} active={mapset.path === selected} pinned busy={busy}
              showSource={false} onSelect={() => onSelect(mapset.path)} />
          ))}
        </Stack>
      )}
      <Group gap="xs" justify="space-between" wrap="nowrap">
        <Text size="xs" c="dimmed" className="mapset-results-label">
          {source === "all" ? t("picker.allMapsets") : source === "stable" ? t("picker.stableMapsets") : t("picker.lazerMapsets")}
        </Text>
        {status && <Text size="xs" c="dimmed" role="status">{status}</Text>}
      </Group>
      <ScrollArea className="mapset-picker-results" type="auto" scrollbars="y" scrollbarSize={8} viewportRef={viewport}>
        <Stack gap={5} pr={8}>
          {matches.slice(0, limit).map((mapset) => mapset.source === "lazer" ? (
            <MapsetCard key={`lazer-${mapset.id}`} mapset={mapset} active={mapset.id === selectedLazer} busy={busy}
              showSource={source === "all"} readMedia={loadLazerCover} onSelect={() => onSelectLazer(mapset.id)} />
          ) : (
            <MapsetCard key={mapset.path} mapset={mapset} active={mapset.path === selected} busy={busy}
              showSource={source === "all"} onSelect={() => onSelect(mapset.path)} />
          ))}
          {matches.length > limit && (
            <Button variant="subtle" size="xs" onClick={() => setLimit((count) => count + PAGE_SIZE)}>{t("picker.more")}</Button>
          )}
          {!matches.length && (
            <Text size="sm" c="dimmed" py={5} role="status">
              {indexing ? t("picker.looking") : source === "lazer" && !lazerFolder
                ? inTauri ? t("picker.findLazer") : t("picker.lazerDesktop")
                : query || filters.length ? t("picker.noMatch") : t("picker.noOthers")}
            </Text>
          )}
        </Stack>
      </ScrollArea>

      <Button w="fit-content" size="xs" variant="default" disabled={busy} leftSection={<IconFolderOpen size={16} />} onClick={onOpenFolder}>
        {t("picker.browse")}
      </Button>
    </Stack>
  );
}

function MapsetCard({ mapset, active, pinned, busy, showSource, readMedia, onSelect }: {
  mapset: MapsetPreview;
  active: boolean;
  pinned?: boolean;
  busy: boolean;
  showSource: boolean;
  readMedia?: (id: string) => Promise<ArrayBuffer>;
  onSelect: () => void;
}) {
  const { language } = useLanguage();
  const { title, artist, mapper, modes, saved, image, source } = mapset;
  const detail = artist || ago(saved, language);
  const sourceName = source === "stable" ? "Stable" : "Lazer";
  const card = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const node = card.current;
    if (!node) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      observer.disconnect();
      setVisible(true);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={card} className="mapset-choice" data-current={pinned || undefined} data-selected={active || undefined}>
      <MapsetCover dir={mapset.source === "stable" ? mapset.path : undefined}
        name={visible ? image : undefined} revision={saved} readMedia={readMedia} />
      <NavLink component="button" type="button" active={active} disabled={busy} noWrap className="mapset-choice-button"
        aria-current={active ? "true" : undefined}
        label={<Group gap={7} wrap="nowrap"><Text size="sm" fw={600} truncate>{title}</Text><MapsetModeIcons modes={modes} /></Group>}
        description={showSource ? `${detail} · ${sourceName}` : detail}
        onClick={onSelect} />
      <MapperLink name={mapper ?? undefined} />
    </div>
  );
}
