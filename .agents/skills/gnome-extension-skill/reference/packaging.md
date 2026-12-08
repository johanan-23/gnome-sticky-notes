# Metadata and the upload zip

Parent: [SKILL.md](../SKILL.md). Sources fetched 2026-11-08:
[anatomy](https://gjs.guide/extensions/overview/anatomy.html),
[review guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html),
[preferences](https://gjs.guide/extensions/development/preferences.html),
[gnome-extensions(1)](https://man.archlinux.org/man/gnome-extensions.1),
gnome-shell `subprojects/extensions-tool/src/command-pack.c` on `main`,
and `parse_zipfile_metadata` in extensions-web.

## metadata.json

```json
{
  "uuid": "example@username.github.io",
  "name": "Example",
  "description": "One sentence about what the extension does.",
  "shell-version": ["49", "50", "51"],
  "url": "https://github.com/username/example",
  "settings-schema": "org.gnome.shell.extensions.example"
}
```

| Field | Rule |
| --- | --- |
| `uuid` | `id@namespace`. Both parts: letters, digits, `.`, `_`, `-`. Namespace is a domain or account you control (`username.github.io`, `username.gmail.com`). Do not use `gnome.org`. The install directory name equals the uuid. |
| `name` | Short. A fork needs its own name. |
| `description` | What it does. `\n` for paragraphs, `*` for a bullet list. Clipboard access must be stated here. |
| `shell-version` | Non-empty array of strings. GNOME 40 and later: major only (`"51"`), which covers that whole release. Pre-40 needs major.minor (`"3.38"`). Stable releases you actually run, plus at most one development release (`"52.alpha"`) when you run that series. Confirm the current stable at <https://release.gnome.org/>. On 2026-11-08 that is `"51"`. |
| `url` | Required on extensions.gnome.org. A git repository where people can report problems. |
| `settings-schema` | The schema id, when the extension has settings. Then call `this.getSettings()` with no arguments. |
| `version` | Whole number (`1`), never `"1"` and never `1.2.3`. The review guidelines mark it deprecated: extensions.gnome.org sets it and will overwrite it. Anatomy says authors should leave it unset, because Shell can upgrade or downgrade from this field. Omit it unless a local tool requires it. |
| `version-name` | Optional user-visible string, 1–16 characters, letters, digits, spaces, and periods, matching `/^(?!^[. ]+$)[a-zA-Z0-9 .]{1,16}$/`. |
| `session-modes` | Omit when the only mode is `user`. |
| `gettext-domain` | Optional. The uuid is a fine domain. |
| `donations` | Omit when unused. Keys: `buymeacoffee`, `custom`, `github`, `kofi`, `liberapay`, `opencollective`, `patreon`, `paypal`. Each value is a string or an array of at most 3 strings. `custom` is an `http` or `https` URL. Other keys are account handles. |

## Zip layout

The archive root is the extension. `metadata.json` and `extension.js`
sit at the top. A parent folder makes the site miss both files:
`parse_zipfile_metadata` opens the names `metadata.json` and
`extension.js` and rejects a zip without them. It also rejects an empty
`extension.js`, a corrupt zip, and an uncompressed size over 5 MB.

```text
example@username.github.io.shell-extension.zip
    extension.js
    metadata.json
    prefs.js
    stylesheet.css
    schemas/org.gnome.shell.extensions.example.gschema.xml
    locale/de/LC_MESSAGES/example@username.github.io.mo
```

Ship the schema XML only. Do not ship `schemas/gschemas.compiled`.
shexli `EGO-P-006` reports compiled schemas when any targeted Shell
version is 45 or newer. The preferences guide says the website and
`gnome-extensions` compile schemas at install time. The anatomy page
still draws `gschemas.compiled` inside the example zip. Leave it out.

Also leave out `venv/`, `dist/`, `node_modules/`, `.git/`, binaries and
libraries, `po/` and `*.pot`, screenshots, `Makefile`, lockfiles, and
build or install scripts. Reviewers can reject a zip full of unused
files. Compiled translations (`.mo`) belong in `locale/`; source `.po`
files do not.

`gnome-extensions pack` (current `command-pack.c`) puts `extension.js`,
`metadata.json`, any of `stylesheet.css`, `stylesheet-dark.css`,
`stylesheet-light.css`, and `prefs.js` at the archive root. It copies
each `schemas/*.gschema.xml` and does not compile them. Every other
file or directory (extra JS modules, `prefs/`, icons, `LICENSE`) needs
its own `--extra-source`. A `po/` directory is compiled into `locale/`
automatically; `.po` files are not copied.

```sh
gnome-extensions pack --force \
    --extra-source=utils.js \
    --extra-source=prefs \
    --extra-source=LICENSE \
    -o .
unzip -l example@username.github.io.shell-extension.zip
```

A hand-made zip is built from inside the extension directory, so paths
stay relative and `schemas/` is preserved. `zip -j` flattens that
directory and is the wrong tool once you have subdirectories.

```sh
cd ~/.local/share/gnome-shell/extensions/example@username.github.io
zip -r ../example@username.github.io.shell-extension.zip . \
    -x './.git/*' -x './po/*' -x './*.po' -x './*.pot' \
    -x './schemas/gschemas.compiled' \
    -x './venv/*' -x './dist/*' -x './node_modules/*'
```

`unzip -l` must show `metadata.json` and `extension.js` with no
directory in front of them.
