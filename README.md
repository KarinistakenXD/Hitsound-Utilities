![Two figures in front of city lights](docs/readme-banner.gif)

# Hitsound Utilities

A desktop tool for hitsounding osu! mapsets. It runs on Windows, Linux and macOS (Apple
silicon and Intel).

Use **Copy Hitsound** to copy hitsounds between difficulties of the same mode. Use
**Detection** to review hitsound placement and possible sample delays in the same mapset.

Magic-Copy and Hitsound-Detective by dudehacker and the Hitsound Copier in Mapping Tools
inspired this project. The layout takes cues from Naxess's Mapset Verifier.
The codebase was written independently.

[![Magic-Copy](https://img.shields.io/badge/Magic--Copy-35485e?style=for-the-badge)](https://github.com/dudehacker/Magic-Copy)
[![Hitsound-Detective](https://img.shields.io/badge/Hitsound--Detective-35485e?style=for-the-badge)](https://github.com/dudehacker/Hitsound-Detective)
[![Mapping Tools](https://img.shields.io/badge/Mapping_Tools-35485e?style=for-the-badge)](https://github.com/OliBomby/Mapping_Tools)
[![Mapset Verifier](https://img.shields.io/badge/Mapset_Verifier-35485e?style=for-the-badge)](https://github.com/Naxesss/MapsetVerifier)

## Using it

1. Start the app. On Windows it looks for `%LOCALAPPDATA%\osu!\Songs`. If it cannot find
   a Songs folder, **Settings** opens so you can choose the osu!stable installation or its
   Songs folder. This build supports osu!stable's loose mapset folders. osu!lazer storage
   is unsupported.
2. Auto-detection follows the most recently saved mapset every 30 seconds. Open **Mapsets**
   to pick a different mapset or browse another folder. Turn off **Auto-detect mapset** in
   Settings to keep a manual selection. Use the reload icon to reread the selected mapset
   immediately. The folder icon opens that mapset's directory.
3. The reference is the difficulty named like `hs`, `hitsounds` or `keysound`. Pick another
   with the reference selector if that guess is wrong. Untick any difficulty that should
   keep its own hitsounds. Mode icons are colored by local, no-mod star estimates using
   [rosu-pp-js](https://github.com/MaxOhn/rosu-pp-js) and osu!'s star color spectrum.
4. Read the preview, then press **Copy hitsounds**. The old files are backed up first, and
   the green box shows where.
5. Open **Detection** to compare each difficulty against a reference. **Resolve this**
   opens the copy preview with the affected difficulty selected. For a missing note,
   open the named difficulty in osu! and use the timestamp link. Use the reload icon after an
   editor save. The tabs share the mapset and have separate reference controls.
6. Detection automatically checks sample delay on entry. Expand **Sample delay** to
   review possible delays. Click a filename to highlight it in Explorer or Finder, or
   open the mapset folder on Linux or when the named file is missing.

### Sample delay

Detection flags estimated onsets later than 5 ms. It checks root WAV and OGG files, excluding
the mapset's song. It counts files it cannot check, including samples above 16 MiB or 30 seconds.
OGG decoding depends on the platform's webview. Verify each warning by ear and make any
changes in an external audio editor. Detection leaves audio and beatmap references untouched.

## What a copy does

- **Timing:** each target keeps its own timing, slider velocity and kiai. Sampleset, custom
  index and volume come from the source. Greenlines are only added where they change
  something.
- **Notes:** at every source time, the sounds go onto the target's notes within ±2 ms.
  Hitnormal plus whistle/finish/clap combinations are placed first. Two of them share a
  note when one object can play both. Keysounds (custom files) take the remaining notes,
  left to right. Extra notes play the default hitnormal.
- **Standard and catch:** slider heads, repeats and tails each get their own additions.
  Sounds at times with no note are listed, not storyboarded.
- **Mania:** sounds with no free note go into the storyboard, the usual keysound workflow.
  You can turn this off. A hitnormal is never storyboarded, since alone it sounds like a
  phantom tap.
- **Taiko:** lol no, making hitsound for taiko is obviously not… Copying additions can
  change the note colour or size.
- **Replaced:** the target's own hitsounds and its storyboard samples are replaced by the
  source's. Slider body sounds and ticks are left alone.

### Files on disk

Each changed `.osu` is written to a temporary file that is then renamed over the original.
If osu!lazer shares a file with stable through a hardlink, lazer's copy stays as it was;
it isn't changed underneath lazer.

Backups go to the app's data folder (`%APPDATA%\io.github.karinistakenxd.hitsound-utilities\backups`
on Windows), never into the Songs folder, because osu! would include them in an `.osz`
export.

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

Detective guesses the reference by the same naming rule as the copier. Use `--source` to
select its exact difficulty name. It reports timestamped differences between difficulties
of the same mode (except taiko). It matches each sound once within ±2 ms by normalized sample
name (without the audio extension) and volume. Implicit hitnormals are excluded. Sounds at
times without a target note edge get a separate count because the difference may be intentional.

When a reference sound placed on a note matches a target storyboard event, Detective
reports the placement separately from missing sound. It distinguishes a storyboard match
with no target note from one with target notes nearby. The report describes the chart data
and leaves the placement decision to the mapper.

Detective leaves the files on disk untouched. It checks named samples by relative filename
and extension, ignoring case. The CLI checks subfolders and shows up to five examples per
category unless you pass `--details`. The desktop report checks named samples in the mapset
root. The comparison covers note edges and embedded storyboard samples. It skips slider
ticks, external `.osb` samples and unused-file checks. Open the app's **Detection** tab to
scan audio files for possible delay.

### Run or build the desktop app

Install Rust and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your
platform. On Windows that includes the MSVC build tools and WebView2. After `npm ci`, run
the app with `npm run tauri dev` or build an installer with `npm run tauri build`.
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
