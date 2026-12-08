# What review rejects

Parent: [SKILL.md](../SKILL.md). Official text:
[review guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html)
and
[best practices](https://gjs.guide/extensions/review-guidelines/best-practices.html).
The four code samples below are patterns that failed review. They are
not a guide to any one extension.

Review looks for malicious code and for these rules. It does not promise
to test behavior. Broken preferences can still be approved. An extension
with no function, unreadable code, or code the author cannot explain is
rejected.

## Lifecycle

Create and modify the Shell only in `enable()`. Destroy it in
`disable()`: widgets, signals, main-loop sources, module-level caches,
and GObject instances. `Gio.Settings` and `St.Widget` are GObjects, so
they wait until `enable()`. Maps and plain objects may exist earlier;
clear anything you fill at runtime.

`GObject.Object.run_dispose()` needs a comment that names the real case.
Do not guard cleanup with `this._destroyed` or `typeof fn === 'function'`.
After `destroy()`, null the reference. On a custom `destroy()`, remove
sources, disconnect signals, drop children, then call `super.destroy()`
last.

Keep lines at or under 200 characters. Comments that restate the
JavaScript are rejected. Empty `enable()` / `disable()` stubs are
rejected. Split a huge `extension.js` into modules. Keep `enable` next
to `disable`.

## try/catch

Best practices, “Avoid unnecessary try-catch”: `destroy()`, `connect()`,
`disconnect()`, `abort()`, and `GLib.Source.remove()` are not wrapped.
A `catch` that only logs or returns a dummy value hides real failures
and is the same mistake.

```js
// rejected
try {
    GLib.Source.remove(this._sourceId);
} catch (e) {
    logError(e);
}

// the call, then clear the id
if (this._sourceId) {
    GLib.Source.remove(this._sourceId);
    this._sourceId = null;
}
```

## Processes

The review guidelines strongly discourage bundled scripts and binaries.
The best-practices page says to talk to other programs over D-Bus and
to keep heavy work in a separate application.

Review has rejected extensions that start a process themselves. Do not
call:

- `GLib.spawn_async`, `GLib.spawn_async_with_pipes`,
  `GLib.spawn_command_line_async`, `GLib.spawn_command_line_sync`,
  `GLib.spawn_sync`
- `Gio.Subprocess` (`Gio.Subprocess.new` and the rest of that API)
- `Meta.WaylandClient.new_subprocess`
- `Util.spawn`, `Util.spawnCommandLine`, `Util.trySpawn`,
  `Util.trySpawnCommandLine` from `resource:///org/gnome/shell/misc/util.js`

There is often no substitute inside the extension. Remove the feature.
A helper that already exists may be used when it is running, or when
D-Bus activates it, without the extension spawning it. Do not ship
executables or libraries. Privileged work, if it is truly required, is
`pkexec` of a program the user cannot rewrite. shexli does not flag
every call in the list above. A clean shexli run is not permission to
spawn.

## Imports and prefs

`gi://Gtk?version=4.0` (and the same query on `Gdk` or any other
namespace) is rejected. The preferences process already loads GTK 4.

```js
import Gtk from 'gi://Gtk';
```

The imports guide’s versioned example is out of date relative to that
rejection. shexli strips `?version` and does not report it. Read the
import lines yourself.

GTK libraries stay out of `extension.js`. Shell libraries stay out of
`prefs.js`. Deprecated modules `ByteArray`, `Lang`, and `Mainloop` stay
out. Use `TextDecoder` / `TextEncoder`, classes, and `GLib.timeout_add`
or `setTimeout`.

## Code of Conduct and legal

Anything distributed from GNOME infrastructure follows the
[GNOME Code of Conduct](https://conduct.gnome.org/): the extension name,
description, text, icons, emoji, other media, and screenshots. The
review page says to open a Code of Conduct report for an approved
extension that still violates it. The same page forbids promoting a
national or international political agenda, telemetry, and copyrighted
or trademarked names, logos, and media without permission.

GNOME Shell is `GPL-2.0-or-later`. An extension distributed on
extensions.gnome.org uses compatible terms (`GPL-2.0-or-later` or
`GPL-3.0-or-later`). Code copied from another extension carries
attribution in the shipped files. Bundled scripts use an OSI-approved
license. JavaScript is readable: no minification, no obfuscation.
TypeScript is shipped as formatted JavaScript. `npm` or `pip` modules
are installed only after an explicit user action, not during `enable()`.

Log sparingly. Declare clipboard use in the description, and do not
ship a default shortcut that reads the clipboard or send clipboard
contents anywhere without a user action (a click or a shortcut the user
set).

## Metadata reminders

`shell-version` is stables you support and at most one development
release. `session-modes: ["user"]` is dropped. `version` is an integer
when present, and the site owns it. Schema id and path use the
`org.gnome.shell.extensions` prefix. The XML file is in the zip and
named `<schema-id>.gschema.xml`.
