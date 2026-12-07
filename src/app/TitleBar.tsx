import { ActionIcon, Button, Group, Popover, Progress, Stack, Text, Title, Tooltip } from "@mantine/core";
import {
  IconArrowLeft, IconArrowRight, IconBrandGithub, IconDownload, IconInfoCircle, IconMinus,
  IconSettings, IconSquare, IconSquares, IconX,
} from "@tabler/icons-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import {
  inTauri, installUpdate, latestRelease, openProjectLink, type ProjectLink, type ReleaseCheck, type UpdateProgress,
} from "./backend";
import { useLanguage } from "./language";
import { useReducedMotion } from "./motion";

const mac = inTauri && /Macintosh|Mac OS X/.test(navigator.userAgent);
const windows = inTauri && navigator.userAgent.includes("Windows");

export function TitleBar({ activity, tools, canBack, canForward, writing, onBack, onForward, onAbout, onSettings, onError }: {
  activity: ReactNode;
  tools?: ReactNode;
  canBack: boolean;
  canForward: boolean;
  writing: boolean;
  onBack: () => void;
  onForward: () => void;
  onAbout: () => void;
  onSettings: () => void;
  onError: (message: string | null) => void;
}) {
  const { t } = useLanguage();
  const dragRegion = mac || windows;
  const cannotOpen = t("titleBar.cannotOpen");
  return (
    <div className="title-bar" data-macos={mac || undefined}>
      <Group gap={7} wrap="nowrap">
        <Title order={1} size="sm" fw={650} className="title-bar-name" data-tauri-drag-region={dragRegion || undefined}>
          Hitsound Utilities
        </Title>
        <Group gap={0} wrap="nowrap" role="group" aria-label={t("titleBar.history")}>
          <ActionIcon variant="subtle" className="toolbar-button" aria-label={t("titleBar.backLabel")}
            title={t("titleBar.back")} disabled={!canBack || writing} onClick={onBack}><IconArrowLeft size={15} /></ActionIcon>
          <ActionIcon variant="subtle" className="toolbar-button" aria-label={t("titleBar.forwardLabel")}
            title={t("titleBar.forward")} disabled={!canForward || writing} onClick={onForward}><IconArrowRight size={15} /></ActionIcon>
        </Group>
      </Group>
      <div className="title-bar-center" data-tauri-drag-region={dragRegion || undefined}>
        {activity}
      </div>
      <Group gap={3} wrap="nowrap" className="title-bar-actions">
        {tools}
        <ReleaseMenu writing={writing} onError={onError} />
        <Tooltip label={t("titleBar.repository")}>
          <ActionIcon variant="subtle" className="toolbar-button" aria-label={t("titleBar.repository")}
            onClick={() => { onError(null); void openProjectLink("repository").catch(() => onError(cannotOpen)); }}>
            <IconBrandGithub size={16} />
          </ActionIcon>
        </Tooltip>
        <Tooltip label={t("titleBar.about")}>
          <ActionIcon variant="subtle" className="toolbar-button" aria-label={t("titleBar.about")} onClick={onAbout}>
            <IconInfoCircle size={16} />
          </ActionIcon>
        </Tooltip>
        <Tooltip label={t("settings.title")}>
          <ActionIcon variant="subtle" className="toolbar-button" aria-label={t("settings.title")} onClick={onSettings}>
            <IconSettings size={16} />
          </ActionIcon>
        </Tooltip>
        {windows && <WindowButtons writing={writing} onError={onError} />}
      </Group>
    </div>
  );
}

function ReleaseMenu({ writing, onError }: { writing: boolean; onError: (message: string | null) => void }) {
  const { t } = useLanguage();
  const reducedMotion = useReducedMotion();
  const [result, setResult] = useState<ReleaseCheck | null>(null);
  const [checking, setChecking] = useState(true);
  const [failed, setFailed] = useState(false);
  const [installing, setInstalling] = useState<UpdateProgress | null>(null);
  const [installFailed, setInstallFailed] = useState(false);

  const check = useCallback(async () => {
    setChecking(true);
    setFailed(false);
    setInstallFailed(false);
    try {
      setResult(await latestRelease());
    } catch {
      setFailed(true);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => { void check(); }, [check]);

  async function install() {
    setInstallFailed(false);
    setInstalling({ step: "downloading", downloaded: 0, total: null });
    try {
      await installUpdate(setInstalling);
    } catch {
      setInstallFailed(true);
    }
    setInstalling(null);
  }

  const available = result?.updateAvailable && !failed;
  const percent = installing?.step === "downloading" && installing.total
    ? Math.min(100, Math.round((installing.downloaded / installing.total) * 100)) : null;
  const message = installing?.step === "installing" ? t("updates.installing")
    : installing ? (percent === null ? t("updates.downloading") : t("updates.downloadingPercent", { percent }))
    : installFailed ? t("updates.installFailed")
    : checking ? t("updates.checking")
    : failed ? t("updates.failed")
    : available ? t("updates.available", { version: result.latest ?? "" })
    : result?.latest ? t("updates.current") : t("updates.none");

  return (
    <Popover width={246} position="bottom-end" withinPortal shadow="md" withArrow
      transitionProps={{
        transition: "pop-bottom-right",
        duration: reducedMotion ? 0 : 190,
        exitDuration: reducedMotion ? 0 : 130,
        timingFunction: "var(--workbench-ease-out)",
      }}>
      <Popover.Target>
        <ActionIcon variant="subtle" className="toolbar-button release-trigger"
          aria-label={available ? t("updates.availableLabel") : t("updates.title")} title={available ? t("updates.availableLabel") : t("updates.title")}>
          <IconDownload size={16} />
          {available && <span className="release-dot" aria-hidden />}
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown className="workbench-modal">
        <Stack gap="xs">
          <Group justify="space-between">
            <Text size="sm" fw={600}>{t("updates.title")}</Text>
            {result && <Text size="xs" c="dimmed">{t("updates.installed", { version: result.installed })}</Text>}
          </Group>
          <Text size="xs" role="status">{message}</Text>
          {installing && <Progress size="xs" value={installing.step === "installing" ? 100 : percent ?? 100}
            animated={percent === null || installing.step === "installing"} aria-hidden />}
          {available && inTauri && <>
            <Button size="compact-xs" disabled={writing || installing !== null} onClick={() => void install()}>
              {t("updates.install")}
            </Button>
            {writing && <Text size="xs" c="dimmed">{t("updates.waitForWrite")}</Text>}
          </>}
          <Button size="compact-xs" variant="light" disabled={checking || installing !== null} onClick={() => void check()}>
            {t("updates.check")}
          </Button>
          <Button size="compact-xs" variant="subtle" onClick={() => {
            onError(null);
            void openProjectLink("releases").catch(() => onError(t("titleBar.cannotOpen")));
          }}>{available ? t("updates.get") : t("updates.releases")}</Button>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}

function WindowButtons({ writing, onError }: { writing: boolean; onError: (message: string | null) => void }) {
  const { t } = useLanguage();
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    const window = getCurrentWindow();
    let mounted = true;
    const update = () => { void window.isMaximized().then((value) => { if (mounted) setMaximized(value); }).catch(() => {}); };
    update();
    const unsubscribe = window.onResized(update);
    void unsubscribe.catch(() => {});
    return () => {
      mounted = false;
      void unsubscribe.then((stop) => stop()).catch(() => {});
    };
  }, []);

  function changeWindow(action: "minimize" | "toggleMaximize" | "close") {
    onError(null);
    void getCurrentWindow()[action]().catch((error: unknown) => onError(String(error)));
  }

  return (
    <Group gap={0} wrap="nowrap" className="title-bar-window" role="group" aria-label={t("window.controls")}>
      <ActionIcon variant="subtle" className="window-button" aria-label={t("window.minimize")} onClick={() => changeWindow("minimize")}>
        <IconMinus size={14} />
      </ActionIcon>
      <ActionIcon variant="subtle" className="window-button" aria-label={maximized ? t("window.restore") : t("window.maximize")}
        onClick={() => changeWindow("toggleMaximize")}>{maximized ? <IconSquares size={14} /> : <IconSquare size={13} />}</ActionIcon>
      <ActionIcon variant="subtle" className="window-button window-close" aria-label={t("window.close")}
        disabled={writing} onClick={() => changeWindow("close")}><IconX size={15} /></ActionIcon>
    </Group>
  );
}

const CREDITS: [ProjectLink, string][] = [
  ["magic_copy", "Magic-Copy"],
  ["hitsound_detective", "Hitsound-Detective"],
  ["mapping_tools", "Mapping Tools"],
  ["mapset_verifier", "Mapset Verifier"],
];

export function AboutLinks() {
  const { t } = useLanguage();
  const [error, setError] = useState(false);
  function open(link: ProjectLink) {
    setError(false);
    void openProjectLink(link).catch(() => setError(true));
  }
  return (
    <Stack gap="sm">
      <div>
        <Text fw={600} size="sm">KarinistakenXD</Text>
        <Button variant="subtle" size="compact-xs" px={0} onClick={() => open("osu_profile")}>{t("about.profile")}</Button>
      </div>
      <div>
        <Text fw={600} size="sm">{t("about.credits")}</Text>
        <Group gap={5}>
          {CREDITS.map(([link, label]) =>
            <Button key={link} size="compact-xs" variant="default" onClick={() => open(link)}>{label}</Button>)}
        </Group>
      </div>
      {error && <Text size="xs" c="red.3" role="alert">{t("titleBar.cannotOpen")}</Text>}
    </Stack>
  );
}
