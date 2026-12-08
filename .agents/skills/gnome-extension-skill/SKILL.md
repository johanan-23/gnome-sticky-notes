---
name: gnome-extension-skill
description: >-
  Create, package, and prepare any GNOME Shell extension for
  extensions.gnome.org. Use when scaffolding an extension, writing
  extension.js or prefs.js, adding a GSettings schema, choosing
  shell-version, building the upload zip, running shexli, or checking
  what EGO review rejects. Covers session mode versus the preferences
  process, GI imports, enable/disable cleanup, and the zip layout.
---

# GNOME Shell extensions

Build any new Shell extension, then package it for review on
[extensions.gnome.org](https://extensions.gnome.org/). This file is the
path. Open a reference only for the step in front of you.

Checked 2026-11-08: GNOME 51, “A Coruña”, is the current stable release
(16 September 2026, [release notes](https://release.gnome.org/51/)).
In `metadata.json`, `shell-version` uses the major, `"51"`. A point
release such as gnome-shell 51.1 stays `"51"`. Read the release notes
again before you freeze the version list. Keep `"51"` when shexli
reports `EGO-M-004` for it. That checker is stale. See
[reference/shexli.md](reference/shexli.md).

The [extensions index](https://gjs.guide/extensions/) has no page titled
“packaging” or “preparing for upload”. Creation is
[Getting Started](https://gjs.guide/extensions/development/creating.html).
Upload is `gnome-extensions upload` (documented on the
[GNOME 49 porting page](https://gjs.guide/extensions/upgrading/gnome-shell-49.html))
and <https://extensions.gnome.org/upload/>.

## 1. Scaffold

`gnome-extensions create` always writes under
`~/.local/share/gnome-shell/extensions/`. The directory name is the UUID.

```sh
gnome-extensions create --interactive
```

The prompt asks for a short name, a one-sentence description, an email-shaped
UUID (`name@username.github.io`), and a template (`Plain` or `Indicator`).
The man page also accepts `--name`, `--description`, `--uuid`,
`--template`, `--prefs`, `--settings-schema`, and `--gettext-domain`.

Required files are `metadata.json` and `extension.js`. GNOME 45 and later
use ES modules. Default-export one class that extends `Extension`, with
`enable()` and `disable()`:

```js
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

export default class ExampleExtension extends Extension {
    enable() {
    }

    disable() {
    }
}
```

A `constructor(metadata)` must call `super(metadata)`. It must not create
widgets, connect signals, add main-loop sources, or change the Shell.
That work belongs in `enable()`.

Wayland, GNOME 49 and later: install `mutter-devkit` (Ubuntu package
`mutter-dev-bin`) and run
`dbus-run-session gnome-shell --devkit --wayland`. GNOME 48 and earlier
use `--nested` instead of `--devkit`. Then, inside that session,
`gnome-extensions enable <uuid>`. On X11, Alt+F2 `restart`, then enable.
The JS engine caches extensions, so repeat that after each edit.
Shell logs: `journalctl -f -o cat /usr/bin/gnome-shell`.

## 2. Session process and preferences process

`extension.js` runs inside `gnome-shell`. A mistake there takes the
session down. UI is Clutter and `St`.

`prefs.js` runs in a separate process. A mistake stays in that process.
UI is GTK 4 and Adwaita. Import the base class from the preferences
resource, capital `Shell`:

```js
import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';
```

Without `prefs.js` there is no preferences button. Open it with
`gnome-extensions prefs <uuid>`. Its logs are the `gjs` process:
`journalctl -f -o cat /usr/bin/gjs`.

Leave `session-modes` out when the extension only runs in the normal
`user` session. That is the default. `unlock-dialog` (lock screen) needs
a reason, a comment in `disable()` explaining it, and every keyboard
signal disconnected while locked. `gdm` is for system extensions on the
login screen. The review guidelines accept only `user` and
`unlock-dialog` for extensions.gnome.org. Details:
[session modes](https://gjs.guide/extensions/topics/session-modes.html).

## 3. Imports

Write GI imports with no version query.

```js
import Gtk from 'gi://Gtk';
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
```

`import Gtk from 'gi://Gtk?version=4.0'` is rejected in review. The
preferences process has already loaded GTK 4. The
[imports guide](https://gjs.guide/extensions/overview/imports-and-modules.html)
still shows `gi://Gtk?version=4.0` and `gi://Gdk?version=4.0`. Do not
copy that query.

In the Shell process, do not import `Gtk`, `Gdk`, or `Adw`.
In the preferences process, do not import `Clutter`, `Meta`, `St`, or
`Shell`. A file imported by both processes imports none of those
libraries. Put prefs-only modules under `prefs/` so the split is obvious.

Shell modules use `resource:///org/gnome/shell/ui/main.js` and the same
prefix for `panelMenu.js`, `popupMenu.js`, and `quickSettings.js`.
Your own files use a relative path (`./utils.js`). `extension.js` and
`prefs.js` default-export their class.

New code targets one Shell series. Skip `?.()` and `typeof x === 'function'`
guards around APIs that exist on that series. Read the porting note for
the series you claim, starting with
[GNOME Shell 51](https://gjs.guide/extensions/upgrading/gnome-shell-51.html).
On 51, `disable()` must not be `async`. Shell throws if it is.

## 4. Enable and disable

`enable()` creates objects, connects signals, and adds sources.
`disable()` reverses each of those, then sets the fields to `null`.
Keep the two methods next to each other. The class that connects a
signal or starts a timeout removes it. `GLib.Source.remove` still runs
in `disable()` when the callback would later return `GLib.SOURCE_REMOVE`.

```js
disable() {
    if (this._sourceId) {
        GLib.Source.remove(this._sourceId);
        this._sourceId = null;
    }
    if (this._handlerId) {
        this._object.disconnect(this._handlerId);
        this._handlerId = null;
    }
    this._widget?.destroy();
    this._widget = null;
    this._settings = null;
}
```

Do not wrap `destroy`, `connect`, `disconnect`, `abort`, or
`GLib.Source.remove` in `try/catch` to log or ignore an error. See
[reference/review.md](reference/review.md).

Do not start a process from the extension. These calls are rejected:
`GLib.spawn_*`, `Gio.Subprocess`, `Meta.WaylandClient.new_subprocess`,
and `Util.spawn` (including `Util.spawnCommandLine` and
`Util.trySpawnCommandLine`). A helper that the extension needs must
already be running, or must be D-Bus activatable, before the extension
talks to it. The extension does not launch it. When nothing like that
exists, remove the feature.

`this.getSettings()` takes no argument once `settings-schema` is in
`metadata.json`. Null the settings object in `disable()`.

## 5. GSettings and prefs.js

Schema id `org.gnome.shell.extensions.<short-id>`, path
`/org/gnome/shell/extensions/<short-id>/`, file
`schemas/org.gnome.shell.extensions.<short-id>.gschema.xml`.

```xml
<?xml version="1.0" encoding="UTF-8"?>
<schemalist>
  <schema id="org.gnome.shell.extensions.example"
          path="/org/gnome/shell/extensions/example/">
    <key name="show-indicator" type="b">
      <default>true</default>
    </key>
  </schema>
</schemalist>
```

For a local install that did not go through `gnome-extensions`, compile
with `glib-compile-schemas schemas/`. The website and `gnome-extensions`
compile on install (since GNOME 44). The upload zip contains the XML
only.

Preferences implement `fillPreferencesWindow(window)` and add
`Adw.PreferencesPage` / `Adw.PreferencesGroup` rows. Bind with
`Gio.Settings.bind`. On GNOME 45 and later, do not use
`getPreferencesWidget()`; shexli reports that as `EGO-C45-001`
(warning). Icons in prefs are `Gtk.Image`. Icons in the Shell are
`St.Icon` or `icon_name`. Use symbolic icon names, not emoji.

Watch settings while developing with
`dconf watch /org/gnome/shell/extensions/example`.

## 6. Metadata, zip, shexli, review

Follow [reference/packaging.md](reference/packaging.md), then
[reference/shexli.md](reference/shexli.md), then
[reference/review.md](reference/review.md).

Upload only when a person who can read the JavaScript will maintain it.
For a generated extension that stays on one machine, the
[best-practices page](https://gjs.guide/extensions/review-guidelines/best-practices.html)
requires this notice in the generated files:

```js
// Generated with AI for personal use.
// Do NOT upload to extensions.gnome.org (EGO) unless you understand JavaScript
// and can maintain this code.
```

Delete those lines before an upload. A zip that still contains them is
treated as unread generated code.

`gnome-extensions upload --accept-tos` submits a pack. The
[man page](https://man.archlinux.org/man/gnome-extensions.1) says
`gnome-extensions upload PACK...` and prefers typing the password at
the prompt. `--password` and `--password-file` leak into logs, the
environment, or the filesystem. This skill does not upload.

## What was checked

Fetched 2026-11-08:

- <https://gjs.guide/extensions/> and the creating, preferences, anatomy,
  imports, session-modes, Shell 51, review-guidelines, and best-practices
  pages linked from it
- <https://conduct.gnome.org/> (linked from the review guidelines)
- `parse_zipfile_metadata` in extensions-web `sweettooth/extensions/models.py`
- PyPI `shexli` 0.2.1 (uploaded 2026-04-10) and a local run
- <https://release.gnome.org/51/>
- skills.sh layout, recorded in [PUBLISH.md](PUBLISH.md)

The logged-in upload form at <https://extensions.gnome.org/upload/>
did not render its instructions. Zip checks below come from the
extensions-web parser and from shexli, not from that form’s HTML.
