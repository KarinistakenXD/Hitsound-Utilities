import { Button, Group, NavLink, ScrollArea, Stack, Text, TextInput } from "@mantine/core";
import { IconFolderOpen, IconSearch } from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { type Mode, modeOf, parseBeatmap } from "../core/beatmap";
import { type MapsetFolder, mapsetHeaders } from "./backend";
import { MapsetModeIcons, MODE_INFO, RulesetIcon } from "./DifficultyLabel";
import { ago } from "./format";
import { MapperLink } from "./MapperLink";
import { coverFile, MapsetCover } from "./MapsetCover";
import "./mapset-picker.css";

interface Props {
  open: boolean;
  songs: string | null;
  mapsets: MapsetFolder[];
  current: MapsetFolder | null;
  live: boolean;
  selected: string | null;
  error: string | null;
  busy: boolean;
  onSelect: (path: string) => void;
  onOpenFolder: () => void;
}

const PAGE_SIZE = 48;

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

export function MapsetList({ open, songs, mapsets, current, live, selected, error, busy, onSelect, onOpenFolder }: Props) {
  const catalogCache = useRef(new Map<string, ReturnType<typeof preview>>());
  const [catalog, setCatalog] = useState(catalogCache.current);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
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
          if (incomplete) setCatalogError("Some details couldn't load. Search by folder or reopen to retry.");
        }
      }
    }
    void index();
    return () => { mounted = false; };
  }, [open, songs, folderPaths]);

  const entries = useMemo(() => mapsets.map((mapset) =>
    catalog.get(mapset.path) ?? preview(mapset)), [mapsets, catalog]);
  const pinned = current && (entries.find(({ path }) => path === current.path) ?? preview(current));
  const terms = normalized(query).trim().split(/\s+/).filter(Boolean);
  const matches = entries.filter(({ path, search, modes }) =>
    path !== current?.path && terms.every((term) => search.includes(term))
      && (!filters.length || filters.some((mode) => modes.includes(mode))));

  function resetResults() {
    setLimit(PAGE_SIZE);
    if (viewport.current) viewport.current.scrollTop = 0;
  }

  return (
    <Stack className="mapset-picker-layout" gap="xs">
      <TextInput type="search" placeholder="Search mapsets" aria-label="Search mapsets" data-autofocus
        leftSection={<IconSearch size={16} aria-hidden />} value={query}
        onChange={(event) => { setQuery(event.currentTarget.value); resetResults(); }} />
      <Group gap={5} role="group" aria-label="Filter by mode">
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
      {error && <Text size="sm" c="red.3" role="alert">{error}</Text>}
      {pinned && (
        <Stack gap={4}>
          <Text size="xs" className="mapset-current-label">{live ? "Current mapset" : "Latest saved mapset"}</Text>
          <MapsetCard mapset={pinned} active={pinned.path === selected} pinned busy={busy} onSelect={onSelect} />
        </Stack>
      )}
      <Group gap="xs" justify="space-between" wrap="nowrap">
        <Text size="xs" c="dimmed" className="mapset-results-label">All mapsets</Text>
        {(loading || catalogError) && <Text size="xs" c="dimmed" role="status">
          {loading ? "Indexing titles and modes…" : catalogError}
        </Text>}
      </Group>
      <ScrollArea className="mapset-picker-results" type="auto" scrollbars="y" scrollbarSize={8} viewportRef={viewport}>
        <Stack gap={5} pr={8}>
          {matches.slice(0, limit).map((mapset) => (
            <MapsetCard key={mapset.path} mapset={mapset} active={mapset.path === selected} busy={busy} onSelect={onSelect} />
          ))}
          {matches.length > limit && (
            <Button variant="subtle" size="xs" onClick={() => setLimit((count) => count + PAGE_SIZE)}>Show more mapsets</Button>
          )}
          {!matches.length && (
            <Text size="sm" c="dimmed" py={5} role="status">
              {loading ? "Indexing mapsets…" : query || filters.length ? "No mapsets match." : "No other mapsets found."}
            </Text>
          )}
        </Stack>
      </ScrollArea>

      <Button w="fit-content" size="xs" variant="default" disabled={busy} leftSection={<IconFolderOpen size={16} />} onClick={onOpenFolder}>
        Browse mapset folder
      </Button>
    </Stack>
  );
}

function MapsetCard({ mapset: { title, artist, mapper, modes, path, saved, image }, active, pinned, busy, onSelect }: {
  mapset: ReturnType<typeof preview>;
  active: boolean;
  pinned?: boolean;
  busy: boolean;
  onSelect: (path: string) => void;
}) {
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
      <MapsetCover dir={path} name={visible ? image : undefined} revision={saved} />
      <NavLink component="button" type="button" active={active} disabled={busy} noWrap className="mapset-choice-button"
        aria-current={active ? "true" : undefined}
        label={<Group gap={7} wrap="nowrap"><Text size="sm" fw={600} truncate>{title}</Text><MapsetModeIcons modes={modes} /></Group>}
        description={artist || ago(saved)}
        onClick={() => onSelect(path)} />
      <MapperLink name={mapper} />
    </div>
  );
}
