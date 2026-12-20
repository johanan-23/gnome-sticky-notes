# Sticky Notes

Sticky notes on the desktop, in soft pastel colors. Notes stay off the dock, the app switcher, and the overview. They can sit on every workspace, and an unfocused note tucks behind other windows.

Sticky Notes is free software under the GNU General Public License, version 2 or any later version. See [LICENSE](LICENSE).

## Daily use

The top-bar icon creates a note, hides or shows every note, and keeps a recycle bin. Settings live in the same menu. The icon can be hidden in Settings; the shortcuts keep working, and Settings stay reachable from the Extensions app.

Settings has an Appearance page: edit, add, reorder or remove the note colors (by picker or hex value), adjust their saturation and contrast, make notes see-through, choose the text and border colors, and pick the color and text size of new notes, with a live preview.

| Action | Default shortcut |
| --- | --- |
| New note at the pointer | Ctrl+Super+N |
| Show or hide every note | Ctrl+Super+H |

Both shortcuts can be changed or turned off in the extension settings. Backspace clears a shortcut.

Notes are stored in `~/.local/share/sticky-notes/notes.json`.

## How it works

The notes are actors in the Shell session, the same kind of widget as the top bar. They are not separate windows, so they stay off the dock, the app switcher, and the overview. Creating a note does not start another process.

`src/` is an earlier GTK notes program. The extension does not launch it, and changes to the extension do not need it.

## Local development

You need GNOME Shell 50 or 51 on Wayland, plus `git`, `python3`, and `glib-compile-schemas` (from the GLib development tools, usually already installed with GNOME).

Clone the repository and install the extension from your checkout:

```bash
git clone https://github.com/johanan-23/gnome-sticky-notes.git
cd gnome-sticky-notes
./install.sh
```

`install.sh` copies `extension/` into `~/.local/share/gnome-shell/extensions/sticky-notes@johanan.in/`, compiles the settings schema there, and enables the extension. The first time, log out and back in so GNOME Shell picks it up.

### Edit, reload, repeat

GNOME Shell on Wayland cannot reload an extension's JavaScript in a running session. After each change, run `./install.sh` again and then either:

- log out and back in, or
- test in a nested Shell so your own session is untouched:

  ```bash
  dbus-run-session gnome-shell --devkit --wayland
  ```

  The nested Shell loads the extension from the same install folder. Notes created there are written to the same `notes.json`, so back it up first if you care about your own notes.

### Logs and settings

Watch Shell output, including errors and `console.log` calls from the extension:

```bash
journalctl -f -o cat /usr/bin/gnome-shell
```

Open the settings window directly:

```bash
gnome-extensions prefs sticky-notes@johanan.in
```

If you add or rename a key in `extension/schemas/org.gnome.shell.extensions.sticky-notes.gschema.xml`, `install.sh` recompiles the schema. Do not commit `gschemas.compiled`.

### Checks

Every pull request must pass the preflight, and CI runs the same script on every pull request, every push to `master`, and before every release:

```bash
npm ci
bash tools/preflight.sh
```

It runs ESLint, the unit tests, ShellCheck, the schema check, builds the upload zip, checks it against the extensions.gnome.org review rules with [shexli](https://pypi.org/project/shexli/), and runs the UI tests. It needs Node.js 24 or newer, ShellCheck, `pip install shexli==0.2.1`, and GNOME Shell for the UI tests (`--no-ui` skips them locally; CI always runs them).

The UI tests (`npm run test:ui`) start a throwaway headless GNOME Shell, separate from your session, and drive the real extension with a virtual mouse and keyboard: creating, dragging, resizing, typing, formatting, menus, shortcuts, every setting, and the preferences window. They save screenshots to `tests/ui/output/` for review. See [AGENTS.md](AGENTS.md) for how to write one, and `tools/headless-shell.sh` to poke at the test shell by hand.

shexli reports `shell-version` 51 as a future release (`EGO-M-004`). That check is out of date, and `check-ego.py` ignores it. Leave `"50"` and `"51"` in `extension/metadata.json`.

Each CI run attaches the built zip as an artifact. Pushing a tag such as `v3` publishes a GitHub release with the zip attached. Uploading to extensions.gnome.org is still done by hand.

## Contributing

1. Fork the repository on GitHub and clone your fork.
2. Create a branch from `master` with a short descriptive name, for example `fix-note-resize`.
3. Make your change, add or update a UI test for it in `tests/ui/`, and run `bash tools/preflight.sh` until it passes. Try it in a real or nested Shell too.
4. Keep commits focused, and write commit messages that say what changed and why.
5. Push the branch to your fork and open a pull request against `master`. In the description, say what the change does, how you tested it, and include a screenshot or short recording for anything visible.

Please do not bump `version` in `extension/metadata.json` or commit anything from `dist/`; the maintainer handles releases.

If you are unsure whether a change is wanted, open an issue first to discuss it.

## Project layout

| Path | What it is |
| --- | --- |
| `extension/` | The Shell extension: `extension.js`, the notes, `prefs.js`, settings schema, icon |
| `assets/` | Icon source (SVG) and the PNG used on the extension's listing page |
| `src/` | The earlier GTK notes program. The extension does not run it. |
| `install.sh` | Install the extension from this checkout for the current user |
| `tools/pack.sh` | Build the extension zip into `dist/` |
| `tools/check-ego.py` | Check the built zip against the extensions.gnome.org review rules |
| `tests/` | Unit tests for `extension/format.js` and `extension/model.js` (`npm test`) |
| `tests/ui/` | UI tests in a headless GNOME Shell (`npm run test:ui`) |
| `tools/preflight.sh` | Every check a change must pass; CI runs it |
| `tools/headless-shell.sh`, `tools/headless-helper/` | Throwaway headless GNOME Shell for the UI tests and for poking at by hand |
| `.github/workflows/` | CI (the preflight) and tag-triggered releases |
| `tools/cc`, `tools/gen-sysroot.sh` | Fallback linker for building `src/` on a machine without a C compiler or gtk4 development files. Not needed for extension work. |
