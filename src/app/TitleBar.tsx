import { ActionIcon, Button, Group, Popover, Stack, Text, Title, Tooltip } from "@mantine/core";
import { useReducedMotion } from "@mantine/hooks";
import {
  IconArrowLeft, IconArrowRight, IconBrandGithub, IconDownload, IconInfoCircle, IconMinus,
  IconSettings, IconSquare, IconSquares, IconX,
} from "@tabler/icons-react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { inTauri, latestRelease, openProjectLink, type ProjectLink, type ReleaseCheck } from "./backend";

const mac = inTauri && /Macintosh|Mac OS X/.test(navigator.userAgent);
const windows = inTauri && navigator.userAgent.includes("Windows");
const cannotOpen = "Couldn't open the link in your browser.";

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
  const dragRegion = mac || windows;
  return (
    <div className="title-bar" data-macos={mac || undefined}>
      <Group gap={7} wrap="nowrap">
        <Title order={1} size="sm" fw={650} className="title-bar-name" data-tauri-drag-region={dragRegion || undefined}>
          Hitsound Utilities
        </Title>
        <Group gap={0} wrap="nowrap" role="group" aria-label="Mapset history">
          <ActionIcon variant="subtle" className="toolbar-button" aria-label="Back to previous mapset"
            title="Back" disabled={!canBack || writing} onClick={onBack}><IconArrowLeft size={15} /></ActionIcon>
          <ActionIcon variant="subtle" className="toolbar-button" aria-label="Forward to next mapset"
            title="Forward" disabled={!canForward || writing} onClick={onForward}><IconArrowRight size={15} /></ActionIcon>
        </Group>
      </Group>
      <div className="title-bar-center" data-tauri-drag-region={dragRegion || undefined}>
        {activity}
      </div>
      <Group gap={3} wrap="nowrap" className="title-bar-actions">
        {tools}
        <ReleaseMenu onError={onError} />
        <Tooltip label="GitHub repository">
          <ActionIcon variant="subtle" className="toolbar-button" aria-label="GitHub repository"
            onClick={() => { onError(null); void openProjectLink("repository").catch(() => onError(cannotOpen)); }}>
            <IconBrandGithub size={16} />
          </ActionIcon>
        </Tooltip>
        <Tooltip label="About and credits">
          <ActionIcon variant="subtle" className="toolbar-button" aria-label="About and credits" onClick={onAbout}>
            <IconInfoCircle size={16} />
          </ActionIcon>
        </Tooltip>
        <Tooltip label="Settings">
          <ActionIcon variant="subtle" className="toolbar-button" aria-label="Settings" onClick={onSettings}>
            <IconSettings size={16} />
          </ActionIcon>
        </Tooltip>
        {windows && <WindowButtons writing={writing} onError={onError} />}
      </Group>
    </div>
  );
}

function ReleaseMenu({ onError }: { onError: (message: string | null) => void }) {
  const reducedMotion = useReducedMotion();
  const [result, setResult] = useState<ReleaseCheck | null>(null);
  const [checking, setChecking] = useState(true);
  const [failed, setFailed] = useState(false);

  const check = useCallback(async () => {
    setChecking(true);
    setFailed(false);
    try {
      setResult(await latestRelease());
    } catch {
      setFailed(true);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => { void check(); }, [check]);

  const available = result?.updateAvailable && !failed;
  const message = checking ? "Checking for updates…"
    : failed ? "Couldn't check GitHub. Try again in a moment."
    : available ? `Version ${result.latest} is available.`
    : result?.latest ? "You're up to date." : "No stable release is published yet.";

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
          aria-label={available ? "Updates available" : "Updates"} title={available ? "Update available" : "Updates"}>
          <IconDownload size={16} />
          {available && <span className="release-dot" aria-hidden />}
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown className="workbench-modal">
        <Stack gap="xs">
          <Group justify="space-between">
            <Text size="sm" fw={600}>Updates</Text>
            {result && <Text size="xs" c="dimmed">Installed {result.installed}</Text>}
          </Group>
          <Text size="xs" role="status">{message}</Text>
          <Button size="compact-xs" variant="light" disabled={checking} onClick={() => void check()}>Check for updates</Button>
          <Button size="compact-xs" variant="subtle" onClick={() => {
            onError(null);
            void openProjectLink("releases").catch(() => onError(cannotOpen));
          }}>{available ? "Get it from GitHub" : "GitHub releases"}</Button>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
}

function WindowButtons({ writing, onError }: { writing: boolean; onError: (message: string | null) => void }) {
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
    <Group gap={0} wrap="nowrap" className="title-bar-window" role="group" aria-label="Window controls">
      <ActionIcon variant="subtle" className="window-button" aria-label="Minimize window" onClick={() => changeWindow("minimize")}>
        <IconMinus size={14} />
      </ActionIcon>
      <ActionIcon variant="subtle" className="window-button" aria-label={maximized ? "Restore window" : "Maximize window"}
        onClick={() => changeWindow("toggleMaximize")}>{maximized ? <IconSquares size={14} /> : <IconSquare size={13} />}</ActionIcon>
      <ActionIcon variant="subtle" className="window-button window-close" aria-label="Close window"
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
  const [error, setError] = useState(false);
  function open(link: ProjectLink) {
    setError(false);
    void openProjectLink(link).catch(() => setError(true));
  }
  return (
    <Stack gap="sm">
      <div>
        <Text fw={600} size="sm">KarinistakenXD</Text>
        <Button variant="subtle" size="compact-xs" px={0} onClick={() => open("osu_profile")}>osu! profile</Button>
      </div>
      <div>
        <Text fw={600} size="sm">Project credits</Text>
        <Group gap={5}>
          {CREDITS.map(([link, label]) =>
            <Button key={link} size="compact-xs" variant="default" onClick={() => open(link)}>{label}</Button>)}
        </Group>
      </div>
      {error && <Text size="xs" c="red.3" role="alert">{cannotOpen}</Text>}
    </Stack>
  );
}
