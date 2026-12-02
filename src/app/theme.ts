import { createTheme, type MantineColorsTuple } from "@mantine/core";

// Dark navy with a light blue accent, in the spirit of Mapset Verifier so the two tools
// feel related when used side by side.
const navy: MantineColorsTuple = [
  "#c9cfd8",
  "#a6b0bf",
  "#8794a8",
  "#465165",
  "#363f50",
  "#283142",
  "#212a38",
  "#1c2431",
  "#151c27",
  "#0e131b",
];
const sky: MantineColorsTuple = [
  "#e3f4ff",
  "#cbe6ff",
  "#99ccff",
  "#66b3ff",
  "#3d9eff",
  "#2491fe",
  "#0e8aff",
  "#0077e3",
  "#006acc",
  "#005bb4",
];

export const theme = createTheme({
  primaryColor: "sky",
  primaryShade: 2,
  colors: { dark: navy, sky },
  defaultRadius: "sm",
  autoContrast: true,
  components: { Badge: { defaultProps: { tt: "none", fw: 500 } } },
  fontFamily: "Inter, Segoe UI, system-ui, sans-serif",
  fontFamilyMonospace: "JetBrains Mono, Consolas, monospace",
});
