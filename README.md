![Two figures in front of city lights](docs/readme-banner.gif)

# Hitsound Utilities

Hitsound Utilities is a community project focused on simplifying osu! hitsounding workflows.

The initial implementation was developed with substantial AI assistance. Development is now focused on maintainer-led improvements, practical mapping feedback, code review and reproducible testing.

Bug reports, technical feedback and contributions are welcome.

## Download

[Browse releases](https://github.com/KarinistakenXD/Hitsound-Utilities/releases) for
**Windows x64** (`.exe`), **Linux x64** (`.AppImage`), or **macOS** (separate `.dmg` files
for Apple silicon and Intel). The macOS builds are unsigned.

## Using it

1. In **Mapsets**, search by title, artist or mapper, or filter by game mode.
   **All** searches both libraries. Choose **Stable** or **Lazer** to show one library.
   Set your Songs folder in **Settings**. Use **Browse mapset folder** for an extracted or standalone mapset.
2. In **Copy Hitsound**, pick a reference and the targets, review the preview, then apply.
   Targets need the same mode and matching timing. Make your own backup first: the app replaces the files directly.
   Extra mania samples on a full chord go into the storyboard. The **Keysound** switch also storyboards samples with no note on their snap.
3. In **Detection**, review the automatic comparison or pick a reference to find hitsound differences, missing hitobjects,
   storyboarded sounds and missing named samples. Use a timestamp to inspect a finding
   in the osu! editor, or **Resolve this** to open the matching copy preview.
4. Expand **Sample delay** to find WAV and OGG files with a possible late onset.
   Click a filename to locate it and make your own backup before continuing.
   Check the samples to resolve or use **Select all** to select every safe cut.
   Choose **Resolve selected**, review the filenames and confirm after three seconds.
   WAV keeps its original audio data after the cut. Ogg Vorbis is re-encoded.

Use the title-bar arrows to revisit mapsets in this session. An earlier map stays
pinned until you return to the current one. **Updates** checks for a newer stable
release and opens GitHub Releases to download it.

**Auto-detect mapset** follows the open editor difficulty on Windows when Hitsound Utilities
uses that osu!stable installation's Songs folder. For song select and gameplay, run
[StreamCompanion](https://piotrekol.github.io/StreamCompanion/guide/getting-started.html)
on Windows with its default local web server port (20727), or use
[tosu](https://github.com/tosuapp/tosu). The reader and Hitsound Utilities need to use
the same Songs folder. Before an editor map is detected, the fallback checks recent
saves every 15 seconds. Closing the editor clears its live indicator and keeps the
edited mapset open until a new live selection comes in. A mapset you open manually
stays selected until you return to the current mapset.
On macOS, you can start with an extracted mapset. For osu!stable under Wine, look for
`Songs` inside your Wine prefix.

Mode icons use local, no-mod star estimates from [rosu-pp-js](https://github.com/MaxOhn/rosu-pp-js)
and osu!'s star colors.

The desktop app checks the open mapset's submitted ID on osu!web for its current status.
Local mapsets are marked with a desktop icon.

**Taiko:** lol no, making hitsound for taiko is obviously not… Copying additions can
change the note colour or size.

**osu!lazer active beatmap.** Start desktop lazer with `OSU_WEBSOCKET_SERVER=1`, then
turn on **Show active osu!lazer beatmap** in Settings. Click the difficulty in the
title bar to open its local mapset in read-only **Detection**. The app finds the
lazer data folder at startup. In Settings, use **Find osu!lazer** to look again
or choose a custom data folder. You can also open any saved local lazer set in
read-only **Detection** through **Mapsets**, including drafts and distinct copies.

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
and WebKitGTK and OpenSSL development packages on Linux. After `npm ci`, run the app with
`npm run tauri dev` or build an installer with `npm run tauri build`.
The local installer goes in `src-tauri/target/release/bundle`.

To include the read-only lazer library reader in a source build, have the .NET 10
SDK on your path and run the following from the repository root.

```sh
npm run build:lazer-reader
npm run tauri -- dev --config src-tauri/tauri.lazer.conf.json
```

Use `build` in place of `dev` to package the reader with the app. The bundled
reader includes its runtime.

Pushing a `v*` tag builds installers for Windows, Linux, and both macOS architectures
and attaches them to a draft GitHub release. Running the **build** workflow manually
on a branch makes the installers available as GitHub Actions artifacts. The macOS
installers are unsigned.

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
python tests/test.py
npm exec -- tsx scripts/copy.ts "<mapset folder>"
```

The copy command previews changes by default. Neither the command nor the desktop app
makes backups. Set the `HSTOOL_MAPS` environment variable to a folder of mapsets
before running `npm test` to check that the parser can round-trip those `.osu` files.

## Layout

- `src/core`: `.osu` parsing, the copier and Detective. Plain TypeScript with no file access, so it's
  testable and reusable.
- `src/app`: the React UI (Mantine).
- `src-tauri`: the desktop shell, local mapset and media access, file reveal and file writes.
- `lazer-reader`: the read-only Realm catalog helper for desktop Detection.
- `scripts`: command-line tools for copy and Detective.
- `tests`: Vitest.
