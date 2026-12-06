import { Group, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { offeredPresets, type OptimizeOptions } from "../core/optimize-plan";
import { formatBytes } from "../core/sample-size";
import { type FormatCounts, type SampleFormat, unifyTargets } from "../core/sample-formats";
import { BitrateSlider } from "./BitrateSlider";
import { DragSegmented } from "./DragSegmented";
import { useLanguage } from "./language";

const PRESETS = [192, 160, 128];
const MIN_KBPS = 32;
const MAX_KBPS = 320;
const OGG_DEFAULT = 128;

const SEGMENTED = {
  size: "xs",
  className: "workbench-segmented",
  withItemsBorders: false,
  transitionDuration: 240,
  transitionTimingFunction: "cubic-bezier(.18, 1, .32, 1)",
} as const;

/**
 * A preset bitrate picker with a Custom choice; `keep` adds a first "Keep current" option.
 * Under a `ceiling` (the mapset's highest OGG bitrate) only lower bitrates are offered, so a
 * setting can't quietly make files bigger.
 */
function BitratePicker({ value, onChange, keep, label, ceiling }: {
  value: number | "keep";
  onChange: (value: number | "keep") => void;
  keep?: boolean;
  label: string;
  ceiling?: number;
}) {
  const { t } = useLanguage();
  const presets = offeredPresets(PRESETS, ceiling);
  const max = ceiling === undefined ? MAX_KBPS : Math.min(MAX_KBPS, ceiling - 1);
  const [custom, setCustom] = useState(() => (typeof value === "number" && !PRESETS.includes(value) ? value : 96));
  const customValue = Math.min(max, Math.max(MIN_KBPS, custom));
  const choice = value === "keep" ? "keep" : presets.includes(value) ? String(value) : "custom";
  if (max < MIN_KBPS) return <Text size="xs" c="dimmed">{t("optimize.ogg.lowest")}</Text>;
  const data = [
    ...(keep ? [{ value: "keep", label: t("optimize.ogg.keep") }] : []),
    ...presets.map((kbps) => ({ value: String(kbps), label: `${kbps} kbps` })),
    { value: "custom", label: t("optimize.custom") },
  ];
  return (
    <Group gap="sm" wrap="wrap">
      <DragSegmented {...SEGMENTED} aria-label={label} data={data} value={choice}
        onChange={(next) => onChange(next === "keep" ? "keep" : next === "custom" ? customValue : Number(next))} />
      {choice === "custom" && (
        <BitrateSlider label={t("optimize.customLabel")} min={MIN_KBPS} max={max} value={customValue}
          onChange={(kbps) => {
            setCustom(kbps);
            onChange(kbps);
          }} />
      )}
    </Group>
  );
}

const FORMAT_ORDER: SampleFormat[] = ["wav", "ogg", "mp3"];

/** Each control appears only when the mapset has samples it applies to. */
export interface UnusedCleanup {
  /** Unused samples nothing names, which can be deleted. */
  deletable: number;
  bytes: number;
  /** Unused samples kept because a difficulty or storyboard names them. */
  kept: { file: string; in: string }[];
  on: boolean;
  onChange: (on: boolean) => void;
}

export function OptimizeReduce({ options, onChange, counts, changes, ceiling, unused }: {
  options: OptimizeOptions;
  onChange: (options: OptimizeOptions) => void;
  counts: FormatCounts;
  /** How many files each target would convert. */
  changes: Record<"ogg" | "wav", number>;
  /** The highest average bitrate among the OGG samples, if any can be measured. */
  ceiling?: number;
  unused?: UnusedCleanup;
}) {
  const { t, tn } = useLanguage();
  const [oggKbps, setOggKbps] = useState(OGG_DEFAULT);
  // A target that would change no file, such as when every name is already taken, isn't offered.
  const targets = unifyTargets(counts).filter((to) => changes[to] > 0);
  const present = FORMAT_ORDER.filter((format) => counts[format] > 0);
  if (!present.length) return <Text size="xs" c="dimmed">{t("optimize.nothingToReduce")}</Text>;

  const mixed = present.length > 1;
  const choice = options.convert?.to ?? "keep";
  const summary = present.map((format) => `${counts[format]} ${format.toUpperCase()}`).join(" · ");

  return (
    <Stack gap="sm">
      {targets.length > 0 && (
        <Stack gap={4}>
          <Group gap="xs">
            <Text size="sm" fw={600}>{t("optimize.format.label")}</Text>
            <Text size="xs" c={mixed ? "orange.3" : "dimmed"}>{summary}</Text>
          </Group>
          <Text size="xs" c="dimmed">
            {mixed ? t("optimize.format.mixed") : counts.mp3 ? t("optimize.format.mp3") : t("optimize.wav.description")}
          </Text>
          <DragSegmented {...SEGMENTED} w="fit-content" aria-label={t("optimize.format.label")} value={choice}
            data={[
              { value: "keep", label: t("optimize.format.keep") },
              ...targets.map((to) => ({ value: to, label: tn(`optimize.format.to-${to}`, changes[to]) })),
            ]}
            onChange={(next) => onChange({ ...options, convert: next === "ogg" ? { to: "ogg", kbps: oggKbps } : next === "wav" ? { to: "wav" } : null })} />
          {options.convert?.to === "ogg" && (
            <BitratePicker label={t("optimize.wav.bitrate")} value={options.convert.kbps}
              onChange={(kbps) => {
                if (kbps === "keep") return;
                setOggKbps(kbps);
                onChange({ ...options, convert: { to: "ogg", kbps } });
              }} />
          )}
          {options.convert?.to === "wav" && <Text size="xs" c="dimmed">{t("optimize.format.wavNote")}</Text>}
        </Stack>
      )}
      {counts.ogg > 0 && options.convert?.to !== "wav" && (
        <Stack gap={4}>
          <Group gap="xs">
            <Text size="sm" fw={600}>{t("optimize.ogg.label")}</Text>
            <Text size="xs" c="dimmed">{tn("optimize.files", counts.ogg)}</Text>
          </Group>
          <Text size="xs" c="dimmed">{t("optimize.ogg.description")}</Text>
          <BitratePicker keep ceiling={ceiling} label={t("optimize.ogg.label")} value={options.ogg}
            onChange={(ogg) => onChange({ ...options, ogg })} />
        </Stack>
      )}
      {unused && (unused.deletable > 0 || unused.kept.length > 0) && (
        <Stack gap={4}>
          <Group gap="xs">
            <Text size="sm" fw={600}>{t("optimize.unusedFiles.label")}</Text>
            {unused.deletable > 0 && <Text size="xs" c="dimmed">{tn("optimize.files", unused.deletable)} · {formatBytes(unused.bytes)}</Text>}
          </Group>
          <Text size="xs" c="dimmed">{t("optimize.unusedFiles.description")}</Text>
          {unused.deletable > 0 && (
            <DragSegmented {...SEGMENTED} w="fit-content" aria-label={t("optimize.unusedFiles.label")} value={unused.on ? "delete" : "keep"}
              data={[
                { value: "keep", label: t("optimize.format.keep") },
                { value: "delete", label: tn("optimize.unusedFiles.delete", unused.deletable) },
              ]}
              onChange={(next) => unused.onChange(next === "delete")} />
          )}
          {unused.kept.length > 0 && (
            <Text size="xs" c="dimmed" style={{ overflowWrap: "anywhere" }}>
              {tn("optimize.unusedFiles.kept", unused.kept.length,
                { files: unused.kept.slice(0, 3).map(({ file, in: where }) => `${file} (${where})`).join(", ") + (unused.kept.length > 3 ? "…" : "") })}
            </Text>
          )}
        </Stack>
      )}
    </Stack>
  );
}
