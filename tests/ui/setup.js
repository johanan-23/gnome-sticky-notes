// Global setup for `npm run test:ui`: one headless GNOME Shell for the whole
// run, with the working tree installed fresh. UI_KEEP=1 leaves it running
// afterwards, for poking at with tools/headless-shell.sh.
import {rmSync} from 'node:fs';

import {OUTPUT, isRunning, startShell, stopShell} from './shell.js';

export function globalSetup() {
    rmSync(OUTPUT, {recursive: true, force: true});
    if (isRunning())
        stopShell();
    startShell();
}

export function globalTeardown() {
    if (process.env.UI_KEEP !== '1')
        stopShell();
}
