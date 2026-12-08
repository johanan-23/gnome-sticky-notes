import Clutter from 'gi://Clutter';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {
    MonitorGroup,
    WorkspaceBackground,
    WorkspaceGroup,
} from 'resource:///org/gnome/shell/ui/workspaceAnimation.js';

// To switch workspace, the Shell covers the window group with a slide built
// from clones of each workspace's wallpaper and windows. The notes are not
// windows, so that cover hides them until the slide ends, and then they pop
// back in. These helpers put a live clone of each note into the slide:
//
// - a desktop note rides on its workspace's wallpaper, under the windows, the
//   way desktop icons do;
// - a note kept on top that is on every workspace stays still above the slide,
//   like a window shown on all workspaces;
// - a note kept on top that belongs to one workspace rides above that
//   workspace's windows.
//
// The clones belong to the slide and are destroyed with it.

export function isWorkspaceSlide(actor) {
    return actor instanceof MonitorGroup;
}

// entries: [{frame, workspace, onTop}] in paint order, bottom first. A
// workspace of -1 means the note is on every workspace.
export function addNoteClones(slide, entries) {
    const monitor = Main.layoutManager.monitors[slide.index];
    if (!monitor)
        return;

    const spaces = new Map();
    for (const child of slide.get_children()) {
        for (const group of child.get_children()) {
            if (group instanceof WorkspaceGroup && group.workspace)
                spaces.set(group.workspace.index(), group);
        }
    }

    for (const {frame, workspace, onTop} of entries) {
        if (!onMonitor(frame, monitor))
            continue;
        if (onTop && workspace < 0) {
            slide.add_child(cloneOf(frame, monitor));
            continue;
        }
        for (const [index, group] of spaces) {
            if (workspace >= 0 && workspace !== index)
                continue;
            const target = onTop
                ? group
                : group.get_children().find(c => c instanceof WorkspaceBackground);
            target?.add_child(cloneOf(frame, monitor));
        }
    }
}

function cloneOf(frame, monitor) {
    return new Clutter.Clone({
        source: frame,
        x: frame.x - monitor.x,
        y: frame.y - monitor.y,
        width: frame.width,
        height: frame.height,
    });
}

function onMonitor(frame, monitor) {
    return frame.x < monitor.x + monitor.width &&
        frame.x + frame.width > monitor.x &&
        frame.y < monitor.y + monitor.height &&
        frame.y + frame.height > monitor.y;
}
