import { Alert, Button, Group, Progress, Stack, Text } from "@mantine/core";
import { formatBytes } from "../core/sample-size";
import { useLanguage } from "./language";

// From this share of the limit on, Optimize suggests ways to make room.
const NEAR = 0.8;

/**
 * The mapset's size against the upload limit, with suggestions when it's close. `after` is
 * the size the current settings would leave, once estimated.
 */
export function UploadLimit({ size, after, limit, onConvert, onDeleteUnused }: {
  size: number;
  after?: number;
  limit: { stable: number; lazer: number };
  /** Offered when converting WAV to OGG is possible and not chosen yet. */
  onConvert?: () => void;
  /** Offered when unused samples can be deleted and that isn't chosen yet. */
  onDeleteUnused?: () => void;
}) {
  const { t } = useLanguage();
  const shown = after ?? size;
  const share = shown / limit.stable;
  const color = share > 1 ? "red" : share >= NEAR ? "orange" : "teal";
  const suggest = share >= NEAR && (onConvert || onDeleteUnused);
  return (
    <Stack gap={6}>
      <Group justify="space-between" gap="xs" wrap="wrap">
        <Text size="sm" fw={600}>{t("optimize.limit.label")}</Text>
        <Text size="xs" c="dimmed">
          {after !== undefined && after !== size
            ? t("optimize.limit.after", { size: formatBytes(size), after: formatBytes(after), limit: formatBytes(limit.stable) })
            : t("optimize.limit.size", { size: formatBytes(size), limit: formatBytes(limit.stable) })}
        </Text>
      </Group>
      <Progress value={Math.min(100, share * 100)} color={color} size="sm" radius="xl"
        aria-label={t("optimize.limit.label")} transitionDuration={300} />
      <Text size="xs" c="dimmed">
        {limit.lazer > limit.stable ? t("optimize.limit.noteLazer", { lazer: formatBytes(limit.lazer) }) : t("optimize.limit.note")}
      </Text>
      {suggest && (
        <Alert color={share > 1 ? "red" : "orange"} variant="light" className="panel-enter"
          title={share > 1 ? t("optimize.limit.over", { size: formatBytes(shown - limit.stable) }) : t("optimize.limit.near")}>
          <Stack gap={6}>
            <Text size="xs">{t("optimize.limit.suggest")}</Text>
            <Group gap="xs">
              {onConvert && <Button size="xs" variant="light" color="orange" onClick={onConvert}>{t("optimize.limit.convert")}</Button>}
              {onDeleteUnused && <Button size="xs" variant="light" color="orange" onClick={onDeleteUnused}>{t("optimize.limit.deleteUnused")}</Button>}
            </Group>
          </Stack>
        </Alert>
      )}
    </Stack>
  );
}
