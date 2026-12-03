import { createTheme, type MantineColorsTuple } from "@mantine/core";

const graphite: MantineColorsTuple = [
  "#dad4d4",
  "#b8adae",
  "#9c9093",
  "#615760",
  "#4a424a",
  "#39323b",
  "#2b262e",
  "#221e25",
  "#19171c",
  "#121014",
];
const apricot: MantineColorsTuple = [
  "#fff3e8",
  "#ffe2cc",
  "#f2b892",
  "#e9a575",
  "#d98c5b",
  "#bf7446",
  "#a75c35",
  "#894828",
  "#6c3720",
  "#542a19",
];

export const theme = createTheme({
  primaryColor: "apricot",
  primaryShade: 2,
  colors: { dark: graphite, apricot },
  defaultRadius: "sm",
  autoContrast: true,
  components: { Badge: { defaultProps: { tt: "none", fw: 500 } } },
  fontFamily: "Inter, Segoe UI, system-ui, sans-serif",
  fontFamilyMonospace: "JetBrains Mono, Consolas, monospace",
});
