![Two figures in front of city lights](docs/readme-banner.gif)

Hitsound Utilities is a community project focused on simplifying osu! hitsounding workflows.

The initial implementation was developed with substantial AI assistance. Development is now focused on maintainer-led improvements, practical mapping feedback, code review and reproducible testing.

Bug reports, technical feedback and contributions are welcome.

# Hitsound Utilities

A desktop tool for hitsounding osu! mapsets. It targets Windows, Linux and macOS (Apple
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

### First launch

Open Hitsound Utilities. Under **Settings → Browse for osu!stable**, you can select your
osu!stable installation or its `Songs` folder.

- On **Windows**, the app first looks in `%LOCALAPPDATA%\osu!\Songs`. Browse to your folder
  if you installed osu! elsewhere.
- On **macOS**, if you use Wineskin, right-click the `osu!.app` wrapper in Finder and choose
  **Show Package Contents** to locate its `Songs` folder. Then select that folder in Settings.
  [osu! macOS installation guide](https://osu.ppy.sh/wiki/en/Client/Installation/macOS)
- On **Linux**, if you use Wine, find `Songs` inside the osu!stable installation in that Wine
  prefix and select it in Settings.

To open a single mapset, choose **Mapsets → Browse mapset folder** and select the folder
containing its `.osu` files and audio.

### Copy and check hitsounds

1. **Auto-detect mapset** follows the most recently saved mapset every 30 seconds. Turn it off
   in Settings to keep a manual selection. Use the reload icon after an editor save and the
   folder icon to open the current mapset's directory.
2. In **Copy Hitsound**, pick the reference difficulty and the targets. The app looks for
   names like `hs`, `hitsounds` or `keysound` when choosing a reference. Review the preview,
   then press **Copy hitsounds**. The app shows where it saved the backups.
3. Open **Detection** to compare difficulties against a reference. **Resolve this** opens
   the copy preview for the affected difficulty. For a missing note, open that difficulty
   in osu! and click the timestamp.
4. Expand **Sample delay** to see WAV and OGG samples with estimated onsets over 5 ms.
   Click a filename to locate it. Listen to the sample before adjusting it in an audio editor.

Mode icons use local, no-mod star estimates from [rosu-pp-js](https://github.com/MaxOhn/rosu-pp-js)
and osu!'s star colors.

### TBA

- Investigate direct **osu!lazer** support. Its [file store](https://github.com/ppy/osu/wiki/User-file-storage)
  names beatmap and audio files by their content hashes and tracks them in a database.
  We'll investigate a separate lazer picker or integration with the existing picker.
- **macOS and Linux** song-file detection with osu!stable under Wine or Wineskin still needs
  testing.

## What a copy does

- Copies the source sampleset, custom index and volume. Adds greenlines where those settings
  change.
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
- Replaces the target's hitsounds and storyboard samples with the source's.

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
