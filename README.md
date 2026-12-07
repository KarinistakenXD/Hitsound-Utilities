![Two figures in front of city lights](docs/readme-banner.gif)

# Hitsound Utilities

Hitsound Utilities is a community project focused on simplifying osu! hitsounding workflows.

It is built with AI assistance, including much of the initial implementation. The maintainer directs and approves each change, reviews the code, tests it on real mapsets and checks for anything that could make the app behave unexpectedly. Changes are guided by practical mapping feedback and covered by reproducible tests.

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

**osu!lazer Edit externally.** To change hitsounds in a lazer set, choose
**File → Edit externally** in lazer's editor. The app opens that editable copy by
itself a few seconds after lazer finishes copying it (with auto-detect on), and
lists it in **Mapsets**. Changes stay in the copy until you click **Finish editing**
in lazer, which imports them. Flatpak lazer on Linux is supported; Snap is not.

## Inspiration

Magic-Copy, Hitsound-Detective and Mapping Tools inspired the hitsounding workflow.
The UI is inspired by Naxess's Mapset Verifier 2.0.

[![Magic-Copy](https://img.shields.io/badge/Magic--Copy-35485e?style=for-the-badge)](https://github.com/dudehacker/Magic-Copy)
[![Hitsound-Detective](https://img.shields.io/badge/Hitsound--Detective-35485e?style=for-the-badge)](https://github.com/dudehacker/Hitsound-Detective)
[![Mapping Tools](https://img.shields.io/badge/Mapping_Tools-35485e?style=for-the-badge)](https://github.com/OliBomby/Mapping_Tools)
[![Mapset Verifier](https://img.shields.io/badge/Mapset_Verifier-35485e?style=for-the-badge)](https://github.com/Naxesss/MapsetVerifier)

## Building from source

See [docs/development.md](docs/development.md) to run, build or test the app, use the terminal checker,
or preview the UI in a browser.
