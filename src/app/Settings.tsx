import { ActionIcon, Badge, Button, CopyButton, Group, Stack, Switch, Text, Tooltip } from "@mantine/core";
import { IconCheck, IconCopy, IconFolderOpen, IconSearch } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { DragSegmented } from "./DragSegmented";
import { type Language, LANGUAGES } from "./i18n";
import { useLanguage } from "./language";
import { type MotionSetting, setMotion, useMotionSetting } from "./motion";

const PICKER = {
  size: "xs",
  className: "workbench-segmented",
  withItemsBorders: false,
  transitionDuration: 240,
  transitionTimingFunction: "cubic-bezier(.18, 1, .32, 1)",
} as const;

/** Windows long-path paths start with \\?\, which means nothing to a reader. */
const readablePath = (path: string) => path.replace(/^\\\\\?\\UNC\\/, "\\\\").replace(/^\\\\\?\\/, "");

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Stack gap="xs" component="section" className="settings-section" aria-label={title}>
      <Text className="settings-heading">{title}</Text>
      {children}
    </Stack>
  );
}

/** A folder path with the Find and Choose actions both games share. */
function FolderSetting({ label, path, placeholder, note, error, busy, onFind, onChoose, findLabel }: {
  label: string;
  path: string | null;
  placeholder: string;
  note?: string | null;
  error?: string | null;
  busy: boolean;
  onFind: () => void;
  onChoose: () => void;
  findLabel: string;
}) {
  const { t } = useLanguage();
  return (
    <Stack gap={6}>
      <div>
        <Text size="sm" fw={600}>{label}</Text>
        <Text size="xs" c={path ? "dimmed" : "orange.3"} style={{ overflowWrap: "anywhere" }}>
          {path ? readablePath(path) : placeholder}
        </Text>
        {note && <Text size="xs" c="dimmed" role="status">{note}</Text>}
        {error && <Text size="xs" c="red.3" role="alert" style={{ overflowWrap: "anywhere" }}>{error}</Text>}
      </div>
      <Group gap="xs">
        <Button size="xs" variant="default" leftSection={<IconSearch size={15} />} disabled={busy} onClick={onFind}>{findLabel}</Button>
        <Button size="xs" variant="default" leftSection={<IconFolderOpen size={16} />} disabled={busy} onClick={onChoose}>
          {t("settings.chooseFolder")}
        </Button>
      </Group>
    </Stack>
  );
}

export interface SettingsProps {
  desktop: boolean;
  stable: { path: string | null; error: string | null; busy: boolean; onFind: () => void; onChoose: () => void };
  auto: boolean;
  onAuto: (value: boolean) => void;
  lazer: {
    path: string | null;
    error?: string;
    checking?: boolean;
    busy: boolean;
    onFind: () => void;
    onChoose: () => void;
  };
  showLazer: boolean;
  onShowLazer: (value: boolean) => void;
  lazerConnected: boolean;
}

export function Settings({ desktop, stable, auto, onAuto, lazer, showLazer, onShowLazer, lazerConnected }: SettingsProps) {
  const { t, language, setLanguage } = useLanguage();
  const motion = useMotionSetting();

  return (
    <Stack gap="lg">
      <Section title={t("settings.general")}>
        <Group justify="space-between" wrap="wrap" gap="xs">
          <Text size="sm" fw={600}>{t("settings.language")}</Text>
          <DragSegmented {...PICKER} aria-label={t("settings.language")} value={language}
            data={(Object.keys(LANGUAGES) as Language[]).map((value) => ({ value, label: <span lang={LANGUAGES[value].lang}>{LANGUAGES[value].name}</span> }))}
            onChange={(value) => setLanguage(value as Language)} />
        </Group>
        <Stack gap={4}>
          <Group justify="space-between" wrap="wrap" gap="xs">
            <Text size="sm" fw={600}>{t("settings.motion")}</Text>
            <DragSegmented {...PICKER} aria-label={t("settings.motion")} value={motion}
              data={(["system", "full", "reduced"] as MotionSetting[]).map((value) => ({ value, label: t(`settings.motion.${value}`) }))}
              onChange={(value) => setMotion(value as MotionSetting)} />
          </Group>
          <Text size="xs" c="dimmed">{t("settings.motion.description")}</Text>
        </Stack>
      </Section>

      <Section title="osu!stable">
        <FolderSetting label={t("settings.stable.folder")} path={stable.path} placeholder={t("settings.stable.none")}
          error={stable.error} busy={stable.busy} onFind={stable.onFind} onChoose={stable.onChoose}
          findLabel={t("settings.stable.find")} />
        <Switch label={t("settings.stable.auto")} description={t("settings.stable.autoDescription")}
          checked={auto} onChange={(event) => onAuto(event.currentTarget.checked)} />
      </Section>

      <Section title="osu!lazer">
        {desktop && (
          <FolderSetting label={t("settings.lazer.folder")} path={lazer.checking ? null : lazer.path}
            placeholder={lazer.checking ? t("settings.lazer.finding") : t("settings.lazer.none")}
            note={lazer.path && lazer.error ? lazer.error : null} error={!lazer.path ? lazer.error : null}
            busy={lazer.busy || Boolean(lazer.checking)} onFind={lazer.onFind} onChoose={lazer.onChoose}
            findLabel={t("settings.lazer.find")} />
        )}
        <Stack gap={6}>
          <Switch checked={showLazer} onChange={(event) => onShowLazer(event.currentTarget.checked)}
            label={(
              <Group gap={8} wrap="nowrap" component="span">
                {t("settings.lazer.active")}
                {showLazer && (
                  <Badge size="xs" variant="light" color={lazerConnected ? "teal" : "gray"} role="status">
                    {lazerConnected ? t("settings.lazer.connected") : t("settings.lazer.waiting")}
                  </Badge>
                )}
              </Group>
            )}
            description={t("settings.lazer.activeDescription")} />
          {showLazer && !lazerConnected && <LazerFeedSetup />}
        </Stack>
      </Section>
    </Stack>
  );
}

type Platform = "windows" | "mac" | "linux";
const PLATFORM: Platform = navigator.userAgent.includes("Windows") ? "windows"
  : navigator.userAgent.includes("Mac") ? "mac" : "linux";

// lazer only serves its live feed when this variable is set before it starts.
const FEED_SETUP: Record<Platform, string> = {
  windows: "setx OSU_WEBSOCKET_SERVER 1",
  mac: "launchctl setenv OSU_WEBSOCKET_SERVER 1",
  linux: "export OSU_WEBSOCKET_SERVER=1",
};

/** How to turn on lazer's live feed on this computer, shown while the app waits for it. */
function LazerFeedSetup() {
  const { t } = useLanguage();
  const command = FEED_SETUP[PLATFORM];
  return (
    <Stack gap={6} className="settings-callout panel-enter">
      <Text size="xs" fw={600}>{t("settings.lazer.setup.title")}</Text>
      <Text size="xs" c="dimmed">{t(`settings.lazer.setup.${PLATFORM}`)}</Text>
      <Group gap={6} wrap="nowrap" className="settings-command">
        <code>{command}</code>
        <CopyButton value={command} timeout={1600}>
          {({ copied, copy }) => (
            <Tooltip label={copied ? t("common.copied") : t("common.copy")} withArrow>
              <ActionIcon size="sm" variant="subtle" color={copied ? "teal" : "gray"} onClick={copy}
                aria-label={copied ? t("common.copied") : t("common.copy")}>
                {copied ? <IconCheck size={14} aria-hidden /> : <IconCopy size={14} aria-hidden />}
              </ActionIcon>
            </Tooltip>
          )}
        </CopyButton>
      </Group>
      {PLATFORM === "windows" && <Text size="xs" c="dimmed">{t("settings.lazer.setup.stillWaiting")}</Text>}
    </Stack>
  );
}
