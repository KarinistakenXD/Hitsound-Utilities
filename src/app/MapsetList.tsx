import { Button, Group, NavLink, ScrollArea, Stack, Text, TextInput } from "@mantine/core";
import { IconFolderOpen, IconSearch } from "@tabler/icons-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { type Mode, modeOf, parseBeatmap } from "../core/beatmap";
import { type MapsetFolder, readMapset, recentMapsets } from "./backend";
import { MapsetModeIcons, MODE_INFO, RulesetIcon } from "./DifficultyLabel";
import { ago } from "./format";
import { coverFile, MapsetCover } from "./MapsetCover";

interface Props {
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
  for (const header of mapset.headers ?? []) {
    const map = readHeader(header);
    const { metadata } = map;
    title ??= metadata.get("TitleUnicode") || metadata.get("Title");
    artist ??= metadata.get("ArtistUnicode") || metadata.get("Artist");
    modes.add(modeOf(map));
    for (const key of ["Title", "TitleUnicode", "Artist", "ArtistUnicode", "Creator"]) {
      const value = metadata.get(key);
      if (value) words.add(value);
    }
  }
  return { ...mapset, title: title ?? mapset.name, artist, modes: [...modes], search: normalized([...words].join(" ")) };
}

function readHeader(text: string) {
  return parseBeatmap(text.split(/\r?\n\[(?:TimingPoints|HitObjects)\]/i, 1)[0]!);
}

export function MapsetList({ songs, mapsets, current, live, selected, error, busy, onSelect, onOpenFolder }: Props) {
  const [catalog, setCatalog] = useState<MapsetFolder[] | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Mode[]>([]);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const viewport = useRef<HTMLDivElement>(null);
  const folderPaths = useMemo(() => JSON.stringify(mapsets.map(({ path }) => path).sort()), [mapsets]);
  useEffect(() => {
    if (!songs) return;
    let mounted = true;
    void recentMapsets(songs, true).then((list) => {
      if (mounted) {
        setCatalog(list);
        setCatalogError(null);
      }
    }).catch(() => {
      if (mounted) setCatalogError("Couldn't read mapset titles or modes. Search by folder name.");
    });
    return () => { mounted = false; };
  }, [songs, folderPaths]);

  const available = catalog ?? mapsets;
  const entries = useMemo(() => available.map(preview), [available]);
  const pinned = current && (entries.find(({ path }) => path === current.path) ?? preview(current));
  const terms = normalized(query).trim().split(/\s+/).filter(Boolean);
  const matches = entries.filter(({ path, search, modes }) =>
    path !== current?.path && terms.every((term) => search.includes(term))
      && (!filters.length || filters.some((mode) => modes.includes(mode))));
  const loading = Boolean(songs && !catalog && !catalogError);

  function resetResults() {
    setLimit(PAGE_SIZE);
    if (viewport.current) viewport.current.scrollTop = 0;
  }

  return (
    <Stack gap="xs">
      <TextInput type="search" placeholder="Search mapsets" aria-label="Search mapsets" data-autofocus
        leftSection={<IconSearch size={16} aria-hidden />} value={query}
        onChange={(event) => { setQuery(event.currentTarget.value); resetResults(); }} />
      <Group gap={5} role="group" aria-label="Filter by mode">
        {MODE_INFO.map(({ mode, name }) => (
          <button type="button" key={mode} className="mapset-mode-filter" aria-label={name}
            aria-pressed={filters.includes(mode)} disabled={Boolean(catalogError)} title={name}
            onClick={() => {
              setFilters((previous) => previous.includes(mode) ? previous.filter((value) => value !== mode) : [...previous, mode]);
              resetResults();
            }}>
            <RulesetIcon mode={mode} />
          </button>
        ))}
      </Group>
      {error && <Text size="sm" c="red.3" role="alert">{error}</Text>}
      {catalogError && <Text size="xs" c="dimmed" role="status">{catalogError}</Text>}
      {pinned && (
        <Stack gap={4}>
          <Text size="xs" className="mapset-current-label">{live ? "Current mapset" : "Latest saved mapset"}</Text>
          <MapsetCard mapset={pinned} active={pinned.path === selected} pinned busy={busy} onSelect={onSelect} />
        </Stack>
      )}
      <Text size="xs" c="dimmed">All mapsets</Text>
      <ScrollArea.Autosize mah="clamp(95px, calc(100dvh - 400px), 320px)" type="auto" viewportRef={viewport}>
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
      </ScrollArea.Autosize>

      <Button w="fit-content" size="xs" variant="default" disabled={busy} leftSection={<IconFolderOpen size={16} />} onClick={onOpenFolder}>
        Browse mapset folder
      </Button>
    </Stack>
  );
}

function MapsetCard({ mapset: { title, artist, modes, path, saved }, active, pinned, busy, onSelect }: {
  mapset: ReturnType<typeof preview>;
  active: boolean;
  pinned?: boolean;
  busy: boolean;
  onSelect: (path: string) => void;
}) {
  const card = useRef<HTMLDivElement>(null);
  const [image, setImage] = useState<string>();
  useEffect(() => {
    const node = card.current;
    if (!node) return;
    let live = true;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      observer.disconnect();
      void readMapset(path).then(({ files, osu }) => {
        if (!live) return;
        setImage(osu.map(({ text }) => coverFile(readHeader(text), files)).find(Boolean));
      }).catch(() => {});
    });
    observer.observe(node);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [path, saved]);

  return (
    <div ref={card} className="mapset-choice" data-current={pinned || undefined} data-selected={active || undefined}>
      <MapsetCover dir={path} name={image} revision={saved} />
      <NavLink component="button" type="button" active={active} disabled={busy} className="mapset-choice-button"
        aria-current={active ? "true" : undefined}
        label={<Group gap={7} wrap="nowrap"><Text size="sm" fw={600} truncate>{title}</Text><MapsetModeIcons modes={modes} /></Group>}
        description={artist || ago(saved)}
        onClick={() => onSelect(path)} />
    </div>
  );
}
