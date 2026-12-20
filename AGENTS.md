# Working on Sticky Notes

The GNOME Shell extension lives in `extension/`. Note colors come from `extension/colors.js` (pure, shared by the extension, the preferences and `tests/colors.test.js`); the Appearance page of the preferences is `extension/prefs/appearance.js` (preferences-only modules go in `extension/prefs/`, where GTK may be imported; `tools/check-ego.py` forbids GTK in every other file). `src/` holds an older Rust notes program that is not shipped.

## The rule: preflight passes before anything merges or ships

```bash
bash tools/preflight.sh
```

This is the gate for every pull request, merge and release. CI runs the same script (`.github/workflows/ci.yml`, job "Preflight") once per GNOME version that `metadata.json` lists: Fedora 44 for GNOME 50 and Fedora 45 for GNOME 51. The release workflow reuses CI. When `shell-version` changes, change that matrix too. Run it locally before you open or update a pull request, and do not call work finished while it fails.

It runs, in order, and reports every step even after a failure:

| Step | What it checks |
| --- | --- |
| ESLint | `extension/`, `tests/`, `tools/` |
| Unit tests | `npm test`: `format.js`, `model.js`, `history.js` in plain Node |
| ShellCheck | `install.sh`, `tools/*.sh` |
| GSettings schema | strict compile of `extension/schemas` |
| Build upload zip | `tools/pack.sh` writes `dist/<uuid>.shell-extension.zip` |
| extensions.gnome.org rules | `tools/check-ego.py` on that zip, with shexli |
| UI tests | `npm run test:ui`: the real extension in a headless GNOME Shell |

Local needs: Node 24+, `npm ci`, `ShellCheck`, `pip install shexli==0.2.1`, and GNOME Shell for the UI step. `--no-ui` skips the UI step on a machine without GNOME Shell; CI still runs it, so a pull request cannot skip it.

## When you change the extension

1. Write or update the UI test for the behaviour first, in the matching file below. A change a user can see or feel needs a test that clicks, drags or types it, not just one that calls the method.
2. Make the change.
3. Run `npm run test:ui` until it passes, then look at the screenshots it wrote to `tests/ui/output/` (Read the PNGs). Tests prove behaviour; the screenshots are how layout, clipping, colour and spacing get reviewed. Say in the pull request what you looked at.
4. Run `bash tools/preflight.sh`.

A new setting needs: a schema key, a preferences row, a line in `tests/ui/prefs.test.js` (the "has a control for every setting" test fails until it has one), and a test in `tests/ui/settings.test.js` that the extension reacts to it while running.

## The UI tests

`npm run test:ui` starts one throwaway headless GNOME Shell (`tests/ui/setup.js`), installs the working tree into it, and runs every `tests/ui/*.test.js` file against it. Nothing touches the desktop you are logged in to: the test shell has its own D-Bus session, XDG folders and keyfile settings.

| File | Covers |
| --- | --- |
| `lifecycle.test.js` | welcome note, loading and saving, damaged files, enable/disable cleanup and leaks |
| `panel-menu.test.js` | top-bar icon and menu: new note, hide/show, on top, delete all, recycle bin, hiding the icon |
| `pointer.test.js` | dragging, resizing, size and screen limits, stacking, right-click, focus |
| `editing.test.js` | typing, keys, undo/redo, clipboard, Escape, locking, growing and scrolling |
| `formatting.test.js` | formatting bar: styles, checkbox and bullet lists, ticking boxes, text size |
| `note-menu.test.js` | right-click menu: colours, duplicate, lock, on top, text size, delete, edit tools |
| `shortcuts.test.js` | global shortcuts, changing and disabling them |
| `settings.test.js` | every setting takes effect while running, including workspaces and fading |
| `prefs.test.js` | the real preferences window, clicked with real input, against the running extension |
| `appearance.test.js` | contrast on all 16 colours, light and dark menus, a screenshot gallery |
| `appearance-settings.test.js` | palette editor (add, edit by hex, move, remove, reset, classic), saturation and contrast, opacity, text color, borders, defaults for new notes, live preview |
| `edges.test.js` | full recycle bin, 60 notes, wheel scrolling, drag-selecting text, keyboard in menus, workspace slides, missing glyphs |

Every test starts from `sh.reset()`: default settings, an empty board (or the notes you pass), no menus or windows. After each test the Shell log must hold no errors or warnings from the extension; a failing test leaves `tests/ui/output/FAILED-<name>.png`.

### Writing a test

Test bodies run inside the Shell with the helper `T` (`tools/headless-helper/extension.js`) and return JSON:

```js
import assert from 'node:assert/strict';
import {describe, it} from 'node:test';
import {note, store, useShell} from './harness.js';

const ctx = useShell();

describe('my feature', () => {
    it('does the thing', async () => {
        await ctx.sh.reset({store: store([note({id: 1, x: 200, y: 200, text: 'Hi'})])});
        const r = await ctx.sh.run(`
            const v = T.view(1);
            await T.clickActor(v.text);
            await T.type(' there');
            return v.note.text;
        `);
        assert.equal(r, 'Hi there');
        await ctx.sh.shot('my-feature');
    });
});
```

`T` gives you:

- State: `T.ext`, `T.board`, `T.settings`, `T.store`, `T.views()`, `T.view(id)`, `T.focused()`, `T.noteMenu()`, `T.panelButton()`, `T.Main`.
- Finding things: `T.box(actor)` (screen x, y, w, h, cx, cy), `T.showing(actor)`, `T.find`, `T.findAll`, `T.byName(root, accessibleName)`, `T.byLabel(root, text)`, `T.menuLabels(menu)`.
- Real input: `T.click(x, y, button, count)`, `T.clickActor(actor)` (waits until it stops moving), `T.rightClickActor`, `T.clickLabel(root, text)`, `T.openPanelMenu()`, `T.drag(x1, y1, x2, y2, {steps, hold})`, `T.type(text)`, `T.key(name, modifiers)` such as `T.key('z', ['Control_L', 'Shift_L'])`, `T.scroll(x, y, down)`, `T.move(x, y)`.
- Timing: `T.wait(ms)`, `T.waitFor(fn, {timeout, what})`. Wait for a condition, never for a guessed time, when there is a condition to wait for.

From Node, `ctx.sh` has `run(body)`, `reset({store, settings})`, `setting(key, value)`, `enable()`, `disable()`, `shot(name)`, `readNotesFile()`, and `openPrefs()`, which returns a `Prefs` with `state()`, `row(title)`, and `click(title, part)` (part: `control`, `plus`, `minus`, `rect`).

### Known bugs

A test for a confirmed bug that is not fixed yet is marked `{todo: 'known bug: ...'}`. It still runs and shows in every report, but does not fail the gate. When you fix the bug, remove the `todo` so the test guards it from then on. Never use `todo` or `skip` to get a failing test out of the way. A bug on one GNOME version only calls `t.todo(...)` inside the test after checking `await ctx.sh.shellVersion()`, so the other versions keep guarding the behaviour.

Open now: none.

### Does the suite catch bugs?

`tools/mutation-check.py` plants known bugs one at a time in a scratch copy and runs the tests that should notice each. Every entry must report CAUGHT; MISSED means a blind spot to close with a test, STALE means the code moved and the entry needs its text updated. It is slow, so it is not in preflight: run it after changing tests, and add an entry when you add behaviour worth guarding. Last run: 12 of 12 caught (the two appearance entries were added later; run them when you touch colors).

### Limits

- The virtual keyboard has a US keymap. Type ASCII with `T.type`; put other text in through the clipboard (`T.St.Clipboard...set_text`, then `T.key('v', ['Control_L'])`), as `editing.test.js` does.
- The headless monitor is 1280×800 at scale 1. HiDPI and multi-monitor layouts are not covered.
- Locally only your installed GNOME Shell is tested; CI covers 50 and 51. To run another version locally, use a Fedora container like CI does (`podman run --privileged`, see `ci.yml` for the packages).
- Multi-monitor layouts and monitors changing while running are not covered: the headless shell has one virtual monitor.

## Driving the test shell by hand

`tools/headless-shell.sh` is the same machinery, for exploring a bug or checking a change by eye:

```bash
tools/headless-shell.sh start                       # install extension/ and start
tools/headless-shell.sh run 'await T.quiet(); return T.views().length;'
tools/headless-shell.sh click 640 400               # also: drag, type, key, prefs
tools/headless-shell.sh shot /tmp/shot.png          # then Read the PNG
tools/headless-shell.sh log                         # look for "JS ERROR"
tools/headless-shell.sh reload                      # after editing extension/
tools/headless-shell.sh stop                        # always stop when done
```

`npm run test:ui` stops a shell started this way and starts its own; `UI_KEEP=1 npm run test:ui` leaves the test shell running afterwards for a look.

## Traps already found

- Never stop processes with `pkill -f <pattern>` or `pgrep -f <pattern> | xargs kill` when the pattern also appears in your own command line: it kills the shell running the command. Use the saved process ids (`headless-shell.sh stop` does), or a pattern like `[g]js` that cannot match itself.
- Virtual input events must use `Clutter.CURRENT_TIME`. Real timestamps put the pointer in the wrong place.
- `gdbus call` parses its arguments as GVariant text. Pass code as a JSON string literal (the scripts do), or quotes break it.
- Under `gjs`, `print()` is block-buffered on a pipe; write to the stdout stream and flush. And code that runs inside `app.run()` reached from a module's top-level `await` cannot itself `await`: promise jobs do not run in that nested loop.
- The headless shell starts in the overview; notes only show after it closes. `T.quiet()` and `reset()` wait for that.
- Extensions listed before startup stay INITIALIZED in headless mode, so the scripts enable them over D-Bus.
- dconf writes are lost in some sandboxes; the test shell uses `GSETTINGS_BACKEND=keyfile`.
- GNOME Shell will not start without a system D-Bus. Containers (CI) have none, so the start script runs a private, empty one when `/run/dbus/system_bus_socket` is missing.
- Screenshots are PNG-encoded by glycin, which sandboxes its loaders with bubblewrap. In a default container that fails and the PNG is empty, so CI runs the container `--privileged`, and `sh.shot()` fails on an empty file.
- Fedora's default `nodejs` is 22; the UI suite needs Node 24+ for `--test-global-setup`. CI uses `actions/setup-node`.
- Wayland socket paths must fit in 108 bytes; the test folder is a short `/tmp/snh.XXXX`.
- D-Bus-activated services must get the test session's environment (`dbus-update-activation-environment` in the start script), or they read the real desktop's settings.
- The preferences base class imports `gi://Shew` from GNOME Shell's private typelib folder (`/usr/lib64/gnome-shell/girepository-1.0` on Fedora). `tests/ui/shell.js` finds it.
