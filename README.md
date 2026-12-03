![Two figures in front of city lights](docs/readme-banner.gif)

# Hitsound Utilities

Hitsound Utilities is a community project focused on simplifying osu! hitsounding workflows.

The initial implementation was developed with substantial AI assistance. Development is now focused on maintainer-led improvements, practical mapping feedback, code review and reproducible testing.

Bug reports, technical feedback and contributions are welcome.

## Download

[Get the latest release](https://github.com/KarinistakenXD/Hitsound-Utilities/releases/latest) for
**Windows x64** (`.exe`), **Linux x64** (`.AppImage`), or **macOS** (separate `.dmg` files
for Apple silicon and Intel). The macOS builds are unsigned.

## Using it

1. In **Mapsets**, search your Songs folder by title, artist or mapper, or filter by game mode.
   Set your Songs folder in **Settings**. Use **Browse mapset folder** for an extracted or
   standalone mapset.
2. In **Copy Hitsound**, pick a reference and the targets, review the preview, then apply.
   Targets need the same mode and matching timing. The app backs up the files it replaces.
   The **Keysound** switch puts leftover mania samples in the storyboard.
3. In **Detection**, choose a reference to find hitsound differences, missing notes,
   storyboarded sounds and missing named samples. Use a timestamp to inspect a finding
   in the osu! editor, or **Resolve this** to open the matching copy preview.
4. Expand **Sample delay** to find WAV and OGG files with a possible late onset.
   Click the filename to locate it and confirm the delay by listening.

**Auto-detect mapset** follows osu!stable through [tosu](https://github.com/tosuapp/tosu) when
both apps use the same Songs folder. The fallback checks recent saves every 15 seconds.
On macOS, you can start with an extracted mapset. For osu!stable under Wine, look for
`Songs` inside your Wine prefix.

Mode icons use local, no-mod star estimates from [rosu-pp-js](https://github.com/MaxOhn/rosu-pp-js)
and osu!'s star colors.

**Taiko:** lol no, making hitsound for taiko is obviously not… Copying additions can
change the note colour or size.

**osu!lazer support is TBA.**

## Inspiration

Magic-Copy, Hitsound-Detective and Mapping Tools inspired the hitsounding workflow.
The UI is inspired by Naxess's Mapset Verifier 2.0.

[![Magic-Copy](https://img.shields.io/badge/Magic--Copy-35485e?style=for-the-badge)](https://github.com/dudehacker/Magic-Copy)
[![Hitsound-Detective](https://img.shields.io/badge/Hitsound--Detective-35485e?style=for-the-badge)](https://github.com/dudehacker/Hitsound-Detective)
[![Mapping Tools](https://img.shields.io/badge/Mapping_Tools-35485e?style=for-the-badge)](https://github.com/OliBomby/Mapping_Tools)
[![Mapset Verifier](https://img.shields.io/badge/Mapset_Verifier-35485e?style=for-the-badge)](https://github.com/Naxesss/MapsetVerifier)

## Run from source

Use Node.js 22.12 or newer. From the repository root, run `npm ci` to install the
dependencies in the lockfile. If PowerShell blocks `npm.ps1`, use `npm.cmd` in the
commands below.

### Hitsound Detective in the terminal

Pass the folder that contains the mapset's `.osu` files. The terminal checker and
the TypeScript tests run with Node.js and npm.

```sh
npm run detective -- "<mapset folder>"
npm run detective -- "<mapset folder>" --source "<difficulty name>" --details
```

Use `--source` to give the exact name of the reference difficulty. Detective compares
difficulties of the same mode (except taiko) and matches samples by name and volume within
±2 ms. The report separates missing sounds from sounds moved into the storyboard and shows
whether the target has a note at that timestamp.

The CLI checks for missing named samples in the mapset folder and its subfolders. Use
`--details` to see the full report. The app's **Detection** tab scans for sample delay.

### Run or build the desktop app

Install Rust and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your
platform. These include MSVC and WebView2 on Windows, Xcode Command Line Tools on macOS,
and WebKitGTK development packages on Linux. After `npm ci`, run the app with
`npm run tauri dev` or build an installer with `npm run tauri build`.
The local installer goes in `src-tauri/target/release/bundle`.

Pushing a `v*` tag builds installers for Windows, Linux, and both macOS architectures
and attaches them to a draft GitHub release. The macOS installers are unsigned.

### Preview the UI in a browser

With a copy of your Songs folder, run one of the following and open the local URL Vite
prints. The preview uses a development file API. Applying a copy writes to the test folder.

```sh
HSTOOL_SONGS="/path/to/a/copy/of/Songs" npm run dev
```

```powershell
$env:HSTOOL_SONGS = 'C:\path\to\a\copy\of\Songs'
npm.cmd run dev
```

### Run the tests or preview a copy

```sh
npm test
npm test -- tests/detective.test.ts tests/sample-delay.test.ts
npm exec -- tsx scripts/copy.ts "<mapset folder>"
```

The copy command previews changes by default. Use the desktop app to apply a copy
with backups. Set the `HSTOOL_MAPS` environment variable to a folder of mapsets
before running `npm test` to check that the parser can round-trip those `.osu` files.

## Layout

- `src/core`: `.osu` parsing, the copier and Detective. Plain TypeScript with no file access, so it's
  testable and reusable.
- `src/app`: the React UI (Mantine).
- `src-tauri`: the desktop shell, local mapset and media access, file reveal and copier backups.
- `scripts`: command-line tools for copy and Detective.
- `tests`: Vitest.
