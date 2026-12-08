# shexli

Parent: [SKILL.md](../SKILL.md).

shexli is the static analyzer extensions.gnome.org runs as an
experimental review check. PyPI release **0.2.1**, uploaded
**2026-04-10**, is the only non-yanked release
(<https://pypi.org/pypi/shexli/json>). It requires Python 3.12 or newer.
Summary: “Static analyzer for GNOME Shell extension reviews”. License:
AGPL-3.0-or-later.

```sh
pip install -U shexli
shexli /path/to/extension-or.zip
shexli /path/to/extension-or.zip --format json
```

The argument is an unpacked extension directory or a zip. Text is the
default. `--format json` prints `spec_version`, `summary`, `findings`,
and `artifacts`.

## How to read it

The first line is the result. `shexli: clean (0 findings, 0 errors, 0
warnings)` means this checker found nothing. `shexli: issues_found (N
findings, E errors, W warnings)` means read every block that follows.

Each finding is:

```text
EGO-M-004  error
Field `shell-version` contains invalid values, more than one development release, or implausible future releases.

  --> metadata.json:3
  |
  | "shell-version": ["45", "46"]
  |
  = rule: metadata shell-version must only include plausible stable releases and at most one development release
  = help: metadata.json must be well-formed
    https://gjs.guide/extensions/review-guidelines/review-guidelines.html#metadata-json-must-be-well-formed
```

`error` is the severity reviewers are shown. `warning` is still a
finding (`EGO-C45-001` is a warning: use `fillPreferencesWindow` on
GNOME 45+). The rule id, the message, the `-->` file and line, the
snippet, and the `help` URL are the parts to fix. JSON repeats the same
facts as `rule_id`, `severity`, `title`, `message`, and `evidence`.
`summary.status` is `clean` or `issues_found`.

**The process exit code is 0 even when findings exist.** Confirmed by
reading `shexli/cli.py` in the 0.2.1 wheel and by running it. Branch on
the status line or on `summary.status`, not on `$?`.

A clean run is not approval. shexli does not flag `gi://Gtk?version=4.0`.
It records spawn names for privilege and synchronous-call checks. It
does not treat “any spawn” as an error, and its spawn list does not
include `Meta.WaylandClient.new_subprocess`. Apply
[review.md](review.md) after shexli.

## EGO-M-004 and GNOME 51

`EGO-M-004` is “metadata shell-version must only include plausible
stable releases and at most one development release”. In the 0.2.1
wheel, `shexli/analyzer/rules/metadata.py` treats every major **greater
than 50** as a future release (`if major > 50`).

Ran 2026-11-08 against a directory whose `shell-version` was
`["50", "51"]`:

```text
shexli: issues_found (1 findings, 1 errors, 0 warnings)

EGO-M-004  error
Field `shell-version` contains invalid values, more than one development release, or implausible future releases.
```

Exit code was 0. The same check fires for `"51"` alone, and for any
higher major. GNOME 51 shipped on 2026-09-16 and is the current stable
([release.gnome.org/51](https://release.gnome.org/51/)). **Do not remove
`"51"`, and do not lower `shell-version`, to silence this finding.**
Confirm the stable series from GNOME’s release notes, then ignore
`EGO-M-004` when its only complaint is a major that those notes already
call stable.

Other `EGO-M-004` cases are real: an empty `shell-version`, a non-string
entry, more than one development release (`52.alpha` and `52.beta`
together), or a version string the parser rejects. Fix those.

The shexli tree inside extensions-web `master` (fetched the same day)
computes a date-based cap instead of hardcoding 50. `pip install -U
shexli` does not install that tree. Trust the wheel you installed, and
still trust GNOME’s release notes over either copy when they disagree.
