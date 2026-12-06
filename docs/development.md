# Developing Hitsound Utilities

How to run, build and test the app from source. For what it does, see the [README](../README.md).

Use Node.js 22.12 or newer. From the repository root, run `npm ci` to install the
dependencies in the lockfile. If PowerShell blocks `npm.ps1`, use `npm.cmd` in the
commands below.

## Hitsound Detective in the terminal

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

## Run or build the desktop app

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

## Preview the UI in a browser

With a copy of your Songs folder, run one of the following and open the local URL Vite
prints. The preview uses a development file API. Applying a copy writes to the test folder.

```sh
HSTOOL_SONGS="/path/to/a/copy/of/Songs" npm run dev
```

```powershell
$env:HSTOOL_SONGS = 'C:\path\to\a\copy\of\Songs'
npm.cmd run dev
```

## Run the tests or preview a copy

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
