#!/bin/bash
# Every check a change must pass before it is merged or released, in one
# command. CI runs the same steps (.github/workflows/ci.yml).
#
#   tools/preflight.sh            all checks
#   tools/preflight.sh --no-ui    skip the headless GNOME Shell tests
#
# Steps: ESLint, unit tests, ShellCheck, GSettings schema, upload zip build,
# extensions.gnome.org review rules (with shexli), and the UI suite in a
# headless GNOME Shell. Stops at nothing: every step runs, then a summary
# lists what failed, and the exit status is non-zero if anything did.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1

ui=1
for arg in "$@"; do
    case "$arg" in
        --no-ui) ui=0 ;;
        *) sed -n '2,12p' "$0"; exit 2 ;;
    esac
done

results=()
failed=0

step() {
    local name="$1"; shift
    printf '\n\033[1m== %s\033[0m\n' "$name"
    local start=$SECONDS
    if "$@"; then
        results+=("PASS  $name ($((SECONDS - start)) s)")
    else
        results+=("FAIL  $name ($((SECONDS - start)) s)")
        failed=1
    fi
}

missing() {
    echo "$1 is not installed. $2" >&2
    return 1
}

need() {
    command -v "$1" >/dev/null || missing "$1" "$2"
}

[[ -d node_modules ]] || step "npm ci" npm ci --no-audit --no-fund

step "ESLint" npx eslint extension tests tools eslint.config.js
step "Unit tests" npm test --silent
step "ShellCheck" bash -c 'command -v shellcheck >/dev/null || { echo "shellcheck is not installed (dnf install ShellCheck)" >&2; exit 1; }
    shellcheck --severity=warning install.sh tools/*.sh'
step "GSettings schema" glib-compile-schemas --strict --dry-run extension/schemas
step "Build upload zip" bash tools/pack.sh
step "extensions.gnome.org rules" bash -c 'command -v shexli >/dev/null || { echo "shexli is not installed (pip install shexli==0.2.1)" >&2; exit 1; }
    python3 tools/check-ego.py dist/*.shell-extension.zip'

if ((ui)); then
    if need gnome-shell "The UI tests need GNOME Shell; use --no-ui to skip them here, CI runs them."; then
        step "UI tests (headless GNOME Shell)" npm run test:ui --silent
    else
        results+=("FAIL  UI tests (gnome-shell missing)")
        failed=1
    fi
else
    results+=("SKIP  UI tests (--no-ui)")
fi

printf '\n\033[1m== Preflight summary\033[0m\n'
printf '%s\n' "${results[@]}"
if ((failed)); then
    printf '\n\033[31mPreflight failed.\033[0m UI failures leave screenshots in tests/ui/output/.\n'
    exit 1
fi
printf '\n\033[32mPreflight passed.\033[0m Screenshots for review: tests/ui/output/\n'
