# Hitsound Utilities

A desktop tool for hitsounding osu! mapsets. It runs on Windows, Linux and macOS (Apple
silicon and Intel).

This first version does one job: **copy every hitsound from your hitsound difficulty to
the other difficulties in one click.** Hitsound checks (inconsistencies, unused and missing
files) and a delay fixer for samples are planned next.

It builds on two tools by dudehacker, [Magic-Copy](https://github.com/dudehacker/Magic-Copy)
and [Hitsound-Detective](https://github.com/dudehacker/Hitsound-Detective), and on the
Hitsound Copier in [Mapping Tools](https://github.com/OliBomby/Mapping_Tools). This is a
new codebase, not a port: no code was copied from those projects. The layout borrows the
look of [Mapset Verifier](https://github.com/Naxesss/MapsetVerifier).

## Using it

1. Start the app. On Windows it finds `%LOCALAPPDATA%\osu!\Songs` by itself. Elsewhere,
   click the folder button at the top right and pick your Songs folder once.
2. The mapset you saved most recently is selected. Save in the editor and press refresh
   to switch to whatever you're working on.
3. The source is the difficulty named like `hs`, `hitsounds` or `keysound`. Pick another
   one if that guess is wrong. Untick any difficulty that should keep its own hitsounds.
4. Read the preview, then press **Copy hitsounds**. The old files are backed up first, and
   the green box shows where.

## What a copy does

- **Timing:** each target keeps its own timing, slider velocity and kiai. Sampleset, custom
  index and volume come from the source. Greenlines are only added where they change
  something.
- **Notes:** at every source time, the sounds go onto the target's notes within ±2 ms.
  Hitnormal plus whistle/finish/clap combinations are placed first. Two of them share a
  note when one object can play both. Keysounds (custom files) take the remaining notes,
  left to right. Extra notes play the default hitnormal.
- **Leftovers (mania):** sounds with no free note go into the storyboard, the usual
  keysound workflow. You can turn this off. A hitnormal is never storyboarded, since alone
  it sounds like a phantom tap.
- **Standard and catch:** slider heads, repeats and tails each get their own additions.
  Sounds at times with no note are listed, not storyboarded.
- **Taiko:** never a target. Whistle, clap and finish decide the note colour there.
- **Replaced:** the target's own hitsounds and its storyboard samples are replaced by the
  source's. Slider body sounds and ticks are left alone.

### Files on disk

Each changed `.osu` is written to a temporary file that is then renamed over the original.
If osu!lazer shares a file with stable through a hardlink, lazer's copy stays as it was;
it isn't changed underneath lazer.

Backups go to the app's data folder (`%APPDATA%\io.github.karinistakenxd.hitsound-utilities\backups`
on Windows), never into the Songs folder, because osu! would include them in an `.osz`
export.

## Building

You need Node 22+, a Rust toolchain, and the [Tauri prerequisites](https://tauri.app/start/prerequisites/)
for your platform. On Windows that means the MSVC build tools and WebView2.

```sh
npm install
npm run tauri dev      # run the app
npm run tauri build    # installer in src-tauri/target/release/bundle
npm test               # core tests
```

Pushing a `v*` tag builds installers for all four platforms on GitHub Actions and attaches
them to a draft release. The macOS builds aren't signed, so the first launch needs
right-click → Open.

### Working on the UI without Tauri

```sh
HSTOOL_SONGS=/path/to/a/copy/of/Songs npm run dev
```

This serves the app to a normal browser, with `vite.config.ts` standing in for the Rust
file commands. Point it at a copy: it writes to that folder.

### Checking the copier on real maps

```sh
npx tsx scripts/copy.ts "<mapset folder>"              # dry run, prints what would change
HSTOOL_MAPS="<folder of mapsets>" npm test             # every .osu must round-trip unchanged
```

## Layout

- `src/core`: `.osu` parsing and the copier. Plain TypeScript with no file access, so it's
  testable and reusable.
- `src/app`: the React UI (Mantine).
- `src-tauri`: the desktop shell and its four file commands.
- `scripts`: the command-line copy.
- `tests`: Vitest.
