// Shared hooks for the UI tests. Each test file calls useShell() once.
//
// Every test starts from reset(): default settings, an empty board, no
// menus or windows. After each test, the Shell log must be free of errors
// and warnings from the extension, and a failed test leaves a screenshot in
// tests/ui/output/ to look at.
import assert from 'node:assert/strict';
import {after, afterEach, before, beforeEach} from 'node:test';

import {Shell} from './shell.js';

export function useShell({reset = true} = {}) {
    const ctx = {sh: null};
    before(() => {
        ctx.sh = new Shell();
    });
    if (reset) {
        beforeEach(async () => {
            await ctx.sh.reset();
        });
    }
    afterEach(async t => {
        const sh = ctx.sh;
        if (!sh)
            return;
        if (!t.passed) {
            const name = `FAILED-${t.fullName ?? t.name}`.replace(/[^\w.-]+/g, '_').slice(0, 120);
            await sh.shot(name).catch(() => {});
        }
        const problems = sh.logProblems();
        sh.markLog();
        assert.deepEqual(problems, [], 'the Shell logged problems during this test');
    });
    after(async () => {
        await ctx.sh?.run('await T.quiet();').catch(() => {});
    });
    return ctx;
}

let nextId = 1;

// A stored note with sensible defaults, for reset({store}).
export function note(fields = {}) {
    const id = fields.id ?? nextId++;
    const text = fields.text ?? '';
    return {
        id,
        x: 120,
        y: 120,
        w: 230,
        h: 180,
        expanded_h: fields.h ?? 180,
        color: 0,
        size: 13,
        collapsed: false,
        locked: false,
        on_top: false,
        text,
        spans: [],
        sizes: [],
        workspace: 0,
        ...fields,
    };
}

export function store(notes = [], extra = {}) {
    const ids = notes.map(n => n.id);
    return {
        version: 1,
        hidden: false,
        next_id: Math.max(0, ...ids) + 1,
        notes,
        trash: [],
        ...extra,
    };
}
