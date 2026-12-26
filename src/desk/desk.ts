import { useSyncExternalStore } from 'react';
import { clean } from '../paths.ts';

/**
 * What lies on the desk of a person on one server: open files, the file beside, and texts that are not saved yet. It is kept for this
 * window of the browser (sessionStorage), so it survives a reload and is gone when the window is closed. Nothing of it reaches the panel.
 */
export interface Draft {
    text: string;
    /** The mark of the text this one began with. Another one now means: somebody changed the file meanwhile. */
    base: string;
}
export interface Desk {
    tabs: string[];
    /** The file in the second place. */
    beside: string | null;
    /** Files with a draft. */
    changed: string[];
}

const TABS = 30;
const nothing: Desk = { tabs: [], beside: null, changed: [] };
const desks = new Map<string, Desk>();
const drafts = new Map<string, Map<string, Draft>>();
const listeners = new Set<() => void>();
const who = () => (globalThis as { PterodactylUser?: { uuid?: string } }).PterodactylUser?.uuid ?? '';
const key = (server: string, what: string) => `filesx.${what}.${who()}.${server}`;

function get(name: string): string | null {
    try {
        return sessionStorage.getItem(name);
    } catch {
        return null;
    }
}
/** Whether it is kept. A full or closed store is no failure: then the text lives in this page alone, and the browser asks before it goes. */
function put(name: string, value: string | null): boolean {
    try {
        if (value === null) sessionStorage.removeItem(name);
        else sessionStorage.setItem(name, value);
        return true;
    } catch {
        return false;
    }
}
const paths = (value: unknown) => (Array.isArray(value) ? [...new Set(value.filter((one): one is string => typeof one === 'string').map(clean))].filter(Boolean).slice(0, TABS) : []);

/** A short mark of a text: enough to see that it is another one. */
export function mark(text: string): string {
    let a = 0x811c9dc5;
    let b = 0x1000193;
    for (let i = 0; i < text.length; i++) {
        const sign = text.charCodeAt(i);
        a = Math.imul(a ^ sign, 0x01000193);
        b = Math.imul(b + sign, 0x5bd1e995) ^ (b >>> 13);
    }
    return `${text.length}.${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}`;
}

function texts(server: string): Map<string, Draft> {
    let known = drafts.get(server);
    if (!known) {
        known = new Map();
        const prefix = `${key(server, 'draft')}.`;
        try {
            for (let i = 0; i < sessionStorage.length; i++) {
                const name = sessionStorage.key(i);
                if (!name?.startsWith(prefix)) continue;
                const one: unknown = JSON.parse(get(name) ?? 'null');
                if (one && typeof one === 'object' && typeof (one as Draft).text === 'string' && typeof (one as Draft).base === 'string') known.set(name.slice(prefix.length), one as Draft);
            }
        } catch {
            // Nothing can be read here: then there is nothing.
        }
        drafts.set(server, known);
    }
    return known;
}

export function deskOf(server: string): Desk {
    let desk = desks.get(server);
    if (!desk) {
        let kept: { tabs?: unknown; beside?: unknown } = {};
        try {
            kept = (JSON.parse(get(key(server, 'desk')) ?? '{}') as typeof kept | null) ?? {};
        } catch {
            // Written by somebody else.
        }
        const changed = [...texts(server).keys()];
        const tabs = paths(kept.tabs);
        // A text that is not saved is never without its tab.
        desk = { tabs: [...tabs, ...changed.filter((one) => !tabs.includes(one))], beside: typeof kept.beside === 'string' ? clean(kept.beside) || null : null, changed };
        desks.set(server, desk);
    }
    return desk;
}

function change(server: string, next: Partial<Desk>) {
    const desk = { ...deskOf(server), ...next };
    desks.set(server, desk);
    put(key(server, 'desk'), JSON.stringify({ tabs: desk.tabs, beside: desk.beside }));
    listeners.forEach((listener) => listener());
}

export const useDesk = (server: string): Desk =>
    useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        () => deskOf(server),
        () => nothing
    );

/** Puts a file among the open ones. When there are too many, the oldest one without a change goes. */
export function openTab(server: string, path: string, after?: string) {
    const { tabs, changed, beside } = deskOf(server);
    if (!path || tabs.includes(path)) return;
    const at = after ? tabs.indexOf(after) + 1 : 0;
    const next = [...tabs];
    next.splice(at > 0 ? at : next.length, 0, path);
    if (next.length > TABS) {
        const gone = next.findIndex((one) => one !== path && one !== beside && !changed.includes(one));
        if (gone >= 0) next.splice(gone, 1);
    }
    change(server, { tabs: next });
}

/** Takes a file off the desk with its draft, and says which one stands in its place. Whoever calls has asked before. */
export function closeTab(server: string, path: string): string | null {
    const { tabs, beside } = deskOf(server);
    const at = tabs.indexOf(path);
    dropDraft(server, path);
    const next = tabs.filter((one) => one !== path);
    change(server, { tabs: next, beside: beside === path ? null : beside });
    return at < 0 ? null : (next[Math.min(at, next.length - 1)] ?? null);
}

export const setBeside = (server: string, path: string | null) => change(server, { beside: path });

/** Files were renamed or moved: their tabs and drafts go with them. */
export function movedTabs(server: string, from: string, to: string) {
    const desk = deskOf(server);
    const now = (path: string) => (path === from ? to : path.startsWith(`${from}/`) ? to + path.slice(from.length) : path);
    if (![...desk.tabs, desk.beside ?? '', ...desk.changed].some((path) => now(path) !== path)) return;
    for (const path of desk.changed) {
        const draft = texts(server).get(path);
        if (now(path) === path || !draft) continue;
        dropDraft(server, path);
        keepDraft(server, now(path), draft);
    }
    change(server, { tabs: [...new Set(deskOf(server).tabs.map(now))], beside: desk.beside && now(desk.beside) });
}

export const draftOf = (server: string, path: string) => texts(server).get(path) ?? null;

const loose = new Set<string>();
export function keepDraft(server: string, path: string, draft: Draft) {
    const name = `${key(server, 'draft')}.${path}`;
    texts(server).set(path, draft);
    if (put(name, JSON.stringify(draft))) loose.delete(name);
    else {
        // The older text under this name would come back as the newest one.
        put(name, null);
        loose.add(name);
    }
    const { changed, tabs } = deskOf(server);
    if (!changed.includes(path) || !tabs.includes(path)) change(server, { changed: [...new Set([...changed, path])], tabs: tabs.includes(path) ? tabs : [...tabs, path] });
}
export function dropDraft(server: string, path: string) {
    const name = `${key(server, 'draft')}.${path}`;
    loose.delete(name);
    put(name, null);
    const { changed } = deskOf(server);
    if (!texts(server).delete(path) && !changed.includes(path)) return;
    change(server, { changed: changed.filter((one) => one !== path) });
}

/** Closing the window takes every draft with it, so the browser asks. */
if (typeof window !== 'undefined')
    window.addEventListener('beforeunload', (event) => {
        if ([...drafts.values()].some((one) => one.size)) event.preventDefault();
    });

/** For tests: as after a reload. */
export const forget = () => {
    desks.clear();
    drafts.clear();
};

const flags = new Map<string, boolean>();
/** What a person likes on every server, such as the tree being there. Kept in this browser. */
export function setLiking(name: string, on: boolean) {
    flags.set(name, on);
    try {
        localStorage.setItem(`filesx.like.${name}`, on ? '1' : '0');
    } catch {
        // Then until the next reload.
    }
    listeners.forEach((listener) => listener());
}
function liking(name: string, first: boolean): boolean {
    let on = flags.get(name);
    if (on === undefined) {
        let kept: string | null = null;
        try {
            kept = localStorage.getItem(`filesx.like.${name}`);
        } catch {
            // The first value then.
        }
        on = kept === null ? first : kept === '1';
        flags.set(name, on);
    }
    return on;
}
export const useLiking = (name: string, first: boolean) =>
    useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        () => liking(name, first)
    );

const small = typeof matchMedia === 'function' ? matchMedia('(max-width: 899px)') : null;
small?.addEventListener('change', () => listeners.forEach((listener) => listener()));
/** The folders: beside the page where there is room, and only when asked for where they would lie above it. Each is remembered on its own. */
export function useTree(): [on: boolean, set: (on: boolean) => void] {
    const wide = useLiking('tree', true);
    const above = useLiking('tree-above', false);
    const is = small?.matches ?? false;
    return [is ? above : wide, (on) => setLiking(is ? 'tree-above' : 'tree', on)];
}
/** A file was chosen: where the folders lie above the page they have done their work. */
export const chosen = () => {
    if (small?.matches && liking('tree-above', false)) setLiking('tree-above', false);
};
