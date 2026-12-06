import { Group, NumberInput, Stack, Text } from "@mantine/core";
import { useState } from "react";
import type { OptimizeOptions } from "../core/optimize-plan";
import { type FormatCounts, type SampleFormat, unifyTargets } from "../core/sample-formats";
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

/** A preset bitrate picker with a Custom choice; `keep` adds a first "Keep current" option. */
function BitratePicker({ value, onChange, keep, label }: {
  value: number | "keep";
  onChange: (value: number | "keep") => void;
  keep?: boolean;
  label: string;
}) {
  const { t } = useLanguage();
  const [custom, setCustom] = useState(() => (typeof value === "number" && !PRESETS.includes(value) ? value : 96));
  const choice = value === "keep" ? "keep" : PRESETS.includes(value) ? String(value) : "custom";
  const data = [
    ...(keep ? [{ value: "keep", label: t("optimize.ogg.keep") }] : []),
    ...PRESETS.map((kbps) => ({ value: String(kbps), label: `${kbps} kbps` })),
    { value: "custom", label: t("optimize.custom") },
  ];
  return (
    <Group gap="xs" wrap="wrap">
      <DragSegmented {...SEGMENTED} aria-label={label} data={data} value={choice}
        onChange={(next) => onChange(next === "keep" ? "keep" : next === "custom" ? custom : Number(next))} />
      {choice === "custom" && (
        <NumberInput size="xs" w={110} aria-label={t("optimize.customLabel")} suffix=" kbps" min={MIN_KBPS} max={MAX_KBPS}
          allowDecimal={false} clampBehavior="blur" value={custom}
          onChange={(next) => {
            const kbps = Number(next);
            setCustom(kbps);
            // Only a finished value in range starts new estimates.
            if (Number.isInteger(kbps) && kbps >= MIN_KBPS && kbps <= MAX_KBPS) onChange(kbps);
          }} />
      )}
    </Group>
  );
}

const FORMAT_ORDER: SampleFormat[] = ["wav", "ogg", "mp3"];

/** Each control appears only when the mapset has samples it applies to. */
export function OptimizeReduce({ options, onChange, counts, changes }: {
  options: OptimizeOptions;
  onChange: (options: OptimizeOptions) => void;
  counts: FormatCounts;
  /** How many files each target would convert. */
  changes: Record<"ogg" | "wav", number>;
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
          <BitratePicker keep label={t("optimize.ogg.label")} value={options.ogg}
            onChange={(ogg) => onChange({ ...options, ogg })} />
        </Stack>
      )}
    </Stack>
  );
}
