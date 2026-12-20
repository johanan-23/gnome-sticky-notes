#!/usr/bin/env python3
"""Check that the UI suite catches real bugs.

Plants one known bug at a time in a scratch copy of the repository, runs the
UI test files that should notice it, and reports CAUGHT or MISSED for each.
A MISSED bug means the suite has a blind spot: add or tighten a test.

Usage: tools/mutation-check.py [--only NAME]

Slow (a headless GNOME Shell per bug), so it is not part of preflight. Run it
after changing tests, and add a bug here when you add a behaviour worth
guarding. Each entry: name, file, exact text to replace, replacement, and the
test files (tests/ui/<name>.test.js) that must fail.
"""
import argparse
import os
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

MUTANTS = [
    ('icon setting ignored', 'extension/extension.js',
     "const show = this._settings.get_boolean('show-indicator');", 'const show = true;',
     ['panel-menu', 'prefs']),
    ('drag not clamped to screen', 'extension/notes.js',
     '        this._clampNote(note);\n        this._layout(drag.view);', '        this._layout(drag.view);',
     ['pointer']),
    ('style toggles wrong bit', 'extension/notes.js',
     'toggleBit(view.note.spans, length, start, end, bit)', 'toggleBit(view.note.spans, length, start, end, 1)',
     ['formatting']),
    ('panel button leaks on disable', 'extension/extension.js',
     '        this._menu?.destroy();\n        this._menu = null;\n        this._board.destroy();',
     '        this._menu = null;\n        this._board.destroy();',
     ['lifecycle']),
    ('notes never saved', 'extension/notes.js',
     'Gio.File.new_for_path(this._path).replace_contents(', 'void (',
     ['lifecycle']),
    ('locked note still editable', 'extension/notes.js',
     'view.text.editable = !view.note.locked;', 'view.text.editable = true;',
     ['editing', 'note-menu']),
    ('Escape does not stop typing', 'extension/notes.js',
     'if (key === Clutter.KEY_Escape) {', 'if (key === -1) {',
     ['editing']),
    ('hidden notes still shown', 'extension/notes.js',
     'const show = this._ready && !this._store.hidden && !this._overview;',
     'const show = this._ready && !this._overview;',
     ['panel-menu', 'shortcuts']),
    ('new notes ignore the width setting', 'extension/notes.js',
     "Math.min(this._settings.get_int('note-width'), maxW)", 'Math.min(230, maxW)',
     ['settings', 'prefs']),
    ('restore from bin does nothing', 'extension/notes.js',
     '        const [note] = this._store.trash.splice(index, 1);\n        this._clampNote(note);',
     '        return;\n        const [note] = this._store.trash.splice(index, 1);\n        this._clampNote(note);',
     ['panel-menu']),
    ('checkbox clicks ignored', 'extension/notes.js',
     'const next = start < 0 ? null : toggleBoxAt(view.note.text, start);', 'const next = null;',
     ['formatting']),
    ('custom font ignored', 'extension/notes.js',
     '            view.text.font_name = this._noteFont(view.note.size);\n            view.text.queue_relayout();',
     '            view.text.queue_relayout();',
     ['settings']),
    ('palette setting ignored', 'extension/notes.js',
     "const next = readPalette(this._settings.get_strv('palette'));", 'const next = this._palette;',
     ['appearance-settings']),
    ('note opacity ignored', 'extension/notes.js',
     '`background-color: ${rgba(colors.background, colors.alpha)};', '`background-color: ${rgba(colors.background, 1)};',
     ['appearance-settings']),
]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--only', help='run only the bug whose name contains this text')
    args = parser.parse_args()

    missed = 0
    for name, path, old, new, files in MUTANTS:
        if args.only and args.only not in name:
            continue
        work = tempfile.mkdtemp(prefix='sticky-mutant-')
        try:
            shutil.copytree(ROOT, work, dirs_exist_ok=True, symlinks=True,
                            ignore=shutil.ignore_patterns('.git', 'target', 'dist', 'output', '.venv', 'venv'))
            target = os.path.join(work, path)
            with open(target) as handle:
                text = handle.read()
            if old not in text:
                print(f'STALE   {name}: the code changed; update this entry in {__file__}')
                missed += 1
                continue
            with open(target, 'w') as handle:
                handle.write(text.replace(old, new, 1))
            cmd = ['node', '--test', '--test-concurrency=1', '--test-global-setup=tests/ui/setup.js',
                   *[f'tests/ui/{f}.test.js' for f in files]]
            run = subprocess.run(cmd, cwd=work, capture_output=True, text=True, timeout=1200,
                                 env={**os.environ, 'SNH_ID': os.environ.get('SNH_ID', '7')})
            failed = [line.strip() for line in run.stdout.splitlines() if line.startswith('  ✖')]
            if failed:
                print(f'CAUGHT  {name}: {len(failed)} test(s) failed, e.g. {failed[0][:90]}', flush=True)
            else:
                print(f'MISSED  {name}: no test failed', flush=True)
                missed += 1
        finally:
            shutil.rmtree(work, ignore_errors=True)
    sys.exit(1 if missed else 0)


if __name__ == '__main__':
    main()
