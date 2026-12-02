import { ActionIcon, Button, Group, NavLink, ScrollArea, Stack, Text, Tooltip } from "@mantine/core";
import { IconFolderOpen, IconRefresh } from "@tabler/icons-react";
import type { MapsetFolder } from "./backend";
import { ago } from "./format";

interface Props {
  mapsets: MapsetFolder[];
  selected: string | null;
  error: string | null;
  onSelect: (path: string) => void;
  onRefresh: () => void;
  onOpenFolder: () => void;
}

export function MapsetList({ mapsets, selected, error, onSelect, onRefresh, onOpenFolder }: Props) {
  return (
    <Stack gap={0} h="100%">
      <Group justify="space-between" px="md" py="sm">
        <Text size="xs" fw={700} c="dimmed" tt="uppercase">
          Recently saved
        </Text>
        <Tooltip label="Refresh — after saving in the editor">
          <ActionIcon variant="subtle" color="gray" size="sm" onClick={onRefresh} aria-label="Refresh">
            <IconRefresh size={16} />
          </ActionIcon>
        </Tooltip>
      </Group>

      <ScrollArea flex={1} px="xs">
        {error && (
          <Text size="sm" c="red" px="sm">
            {error}
          </Text>
        )}
        {mapsets.map((m) => (
          <NavLink
            key={m.path}
            active={m.path === selected}
            label={
              <Text size="sm" lineClamp={2}>
                {m.name}
              </Text>
            }
            description={ago(m.saved)}
            onClick={() => onSelect(m.path)}
            styles={{ root: { borderRadius: "var(--mantine-radius-sm)" } }}
          />
        ))}
      </ScrollArea>

      <Button m="md" variant="default" leftSection={<IconFolderOpen size={16} />} onClick={onOpenFolder}>
        Open another folder
      </Button>
    </Stack>
  );
}
