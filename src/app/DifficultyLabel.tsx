import { Group, Select, Text, Tooltip } from "@mantine/core";
import { IconStarFilled } from "@tabler/icons-react";
import { Mode, modeOf, versionOf } from "../core/beatmap";
import type { Difficulty } from "../core/mapset";
import catchIcon from "./assets/modes/catch.png";
import maniaIcon from "./assets/modes/mania.png";
import osuIcon from "./assets/modes/osu.png";
import taikoIcon from "./assets/modes/taiko.png";

// osu!'s star spectrum. Lift dark colours for readable icons on the app's navy background.
// See public/third-party/osu-LICENCE.txt for attribution.
const STAR_COLORS = [
  [0.1, 0x4290fb], [1.25, 0x4fc0ff], [2, 0x4fffd5], [2.5, 0x7cff4f], [3.3, 0xf6f05c],
  [4.2, 0xff8068], [4.9, 0xff4e6f], [5.8, 0xc645b8], [6.7, 0x6563de], [7.7, 0x18158e], [9, 0],
] as const;

function starColor(stars?: number) {
  if (stars === undefined) return undefined;
  const index = STAR_COLORS.findIndex(([value]) => stars <= value);
  const end = STAR_COLORS[index < 0 ? STAR_COLORS.length - 1 : index]!;
  const start = STAR_COLORS[Math.max(0, (index < 0 ? STAR_COLORS.length - 1 : index) - 1)]!;
  const mix = end[0] === start[0] ? 0 : Math.min(1, (stars - start[0]) / (end[0] - start[0]));
  const channels = [16, 8, 0].map((shift) =>
    Math.round(((start[1] >> shift) & 255) * (1 - mix) + ((end[1] >> shift) & 255) * mix),
  );
  const color = `rgb(${channels.join(" ")})`;
  return stars >= 5.8 ? `color-mix(in srgb, ${color} 53%, white)` : color;
}

function difficultyName({ map, file }: Difficulty) {
  const keys = map.difficulty.get("CircleSize");
  const name = versionOf(map) || file;
  return modeOf(map) === Mode.Mania && keys ? `[${keys}K] ${name}` : name;
}

export function DifficultyLabel({ difficulty, strong = false }: { difficulty: Difficulty; strong?: boolean }) {
  const { stars } = difficulty;
  return (
    <Group gap={6} wrap="nowrap" title={stars === undefined ? undefined : `${stars.toFixed(2)}★ · local estimate`}>
      <IconStarFilled size={13} style={{ flexShrink: 0, opacity: stars === undefined ? 0.38 : 1 }} aria-hidden />
      <Text size="sm" fw={strong ? 600 : 400} style={{ overflowWrap: "anywhere" }}>{difficultyName(difficulty)}</Text>
    </Group>
  );
}

const MODE_INFO = [
  { name: "osu!", icon: osuIcon },
  { name: "taiko", icon: taikoIcon },
  { name: "catch", icon: catchIcon },
  { name: "mania", icon: maniaIcon },
];

export function ModeIcon({ difficulty }: { difficulty: Difficulty }) {
  const info = MODE_INFO[modeOf(difficulty.map)];
  if (!info) return null;
  const mask = `url("${info.icon}") center / contain no-repeat`;
  const color = starColor(difficulty.stars);
  return (
    <Tooltip label={difficulty.stars === undefined ? info.name : `${info.name} · ${difficulty.stars.toFixed(2)}★`}>
      <span role="img" aria-label={info.name} style={{
        display: "block", width: 18, height: 18, marginInline: "auto", flexShrink: 0,
        backgroundColor: color ?? "var(--mantine-color-dark-1)", mask, WebkitMask: mask,
      }} />
    </Tooltip>
  );
}

export function DifficultyPicker({ diffs, value, disabled, onChange }: {
  diffs: Difficulty[];
  value?: string;
  disabled: boolean;
  onChange: (file: string) => void;
}) {
  const selected = diffs.find((difficulty) => difficulty.file === value);
  return (
    <Select
      label="Reference difficulty"
      placeholder="Choose a difficulty"
      w={300}
      maw="100%"
      value={value ?? null}
      disabled={disabled}
      allowDeselect={false}
      onChange={(file) => { if (file) onChange(file); }}
      data={diffs.map((difficulty) => ({ value: difficulty.file, label: difficultyName(difficulty) }))}
      renderOption={({ option }) => {
        const difficulty = diffs.find(({ file }) => file === option.value)!;
        return <Group gap={7} wrap="nowrap"><ModeIcon difficulty={difficulty} /><DifficultyLabel difficulty={difficulty} /></Group>;
      }}
      leftSection={selected ? <ModeIcon difficulty={selected} /> : undefined}
    />
  );
}
