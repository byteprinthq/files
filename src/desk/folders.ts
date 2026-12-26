import { http } from '@pterodactyl/sdk';
import { useSyncExternalStore } from 'react';
import { address, why } from '../api';
import { join, nameOf } from '../paths';
import { arrange, rowsOf, type Entry, type Row } from './rows';

/** The folders of a server that were seen, each asked for once: when somebody opens it. */
interface Folders {
    lists: ReadonlyMap<string, readonly Entry[]>;
    more: ReadonlySet<string>;
    open: ReadonlySet<string>;
    asking: ReadonlySet<string>;
    wrong: ReadonlyMap<string, string>;
    top: number;
}
const first = (): Folders => ({ lists: new Map(), more: new Set(), open: new Set(), asking: new Set(), wrong: new Map(), top: 0 });
const all = new Map<string, Folders>();
const listeners = new Set<() => void>();
const openKey = (server: string) => `filesx.folders.${server}`;

export function foldersOf(server: string): Folders {
    let one = all.get(server);
    if (!one) {
        one = first();
        try {
            const kept: unknown = JSON.parse(sessionStorage.getItem(openKey(server)) ?? '[]');
            if (Array.isArray(kept)) one.open = new Set(kept.filter((path): path is string => typeof path === 'string').slice(0, 200));
        } catch {
            // All closed then.
        }
        all.set(server, one);
    }
    return one;
}
function change(server: string, next: Partial<Folders>) {
    all.set(server, { ...foldersOf(server), ...next });
    if (next.open) {
        try {
            sessionStorage.setItem(openKey(server), JSON.stringify([...next.open].slice(-200)));
        } catch {
            // It is open now, that is enough.
        }
    }
    listeners.forEach((listener) => listener());
}
export const useFolders = (server: string) =>
    useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        () => foldersOf(server)
    );

const with_ = <T,>(set: ReadonlySet<T>, ...add: T[]) => new Set([...set, ...add]);
const without = <T,>(set: ReadonlySet<T>, ...gone: T[]) => new Set([...set].filter((one) => !gone.includes(one)));

/** The list of a folder as somebody else got it anyway: no question of ours for it. */
export function seen(server: string, folder: string, entries: Entry[], more = false) {
    const now = foldersOf(server);
    change(server, { lists: new Map(now.lists).set(folder, arrange(entries)), more: more ? with_(now.more, folder) : without(now.more, folder), wrong: new Map([...now.wrong].filter(([one]) => one !== folder)) });
}

/** Asks for folders that are not known yet (or for all of these, with `again`), in one question. */
export async function ask(server: string, folders: string[], again = false) {
    const now = foldersOf(server);
    const wanted = [...new Set(folders)].filter((one) => !now.asking.has(one) && (again || !now.lists.has(one)));
    if (!wanted.length) return;
    change(server, { asking: with_(now.asking, ...wanted) });
    try {
        for (let at = 0; at < wanted.length; at += 20) {
            const { data } = await http.post<{ folders: Record<string, { entries: [string, 0 | 1 | 2, number, number][]; more: boolean } | null> }>(`${address(server)}/folders`, { folders: wanted.slice(at, at + 20).map((one) => `/${one}`) }, { timeout: 60_000 });
            const known = foldersOf(server);
            const lists = new Map(known.lists);
            const more = new Set(known.more);
            const wrong = new Map(known.wrong);
            let open = known.open;
            for (const [path, list] of Object.entries(data.folders)) {
                const folder = path.replace(/^\//, '');
                wrong.delete(folder);
                if (list) {
                    lists.set(folder, arrange(list.entries.map(([name, kind, size, modified]) => ({ name, folder: kind === 1, link: kind === 2, size, modified }))));
                    if (list.more) more.add(folder);
                    else more.delete(folder);
                } else {
                    // Gone meanwhile.
                    lists.delete(folder);
                    open = without(open, folder);
                }
            }
            change(server, { lists, more, wrong, ...(open === known.open ? {} : { open }) });
        }
    } catch (error) {
        const said = why(error);
        change(server, { wrong: new Map([...foldersOf(server).wrong, ...wanted.map((one): [string, string] => [one, said])]) });
    } finally {
        change(server, { asking: without(foldersOf(server).asking, ...wanted) });
    }
}

export function toggle(server: string, folder: string, on?: boolean) {
    const { open } = foldersOf(server);
    const next = on ?? !open.has(folder);
    if (next !== open.has(folder)) change(server, { open: next ? with_(open, folder) : without(open, folder) });
    if (next) void ask(server, [folder]);
}

/** Opens every folder on the way to a path, and asks for all of them at once. */
export function reveal(server: string, folder: string) {
    const way = folder ? folder.split('/').map((_, i, parts) => parts.slice(0, i + 1).join('/')) : [];
    const { open } = foldersOf(server);
    if (way.some((one) => !open.has(one))) change(server, { open: with_(open, ...way) });
    // What is needed first, first: another open folder with thousands of files may take the node many seconds.
    void ask(server, ['', ...way]).then(() => ask(server, [...foldersOf(server).open].slice(-40)));
}

export const keepTop = (server: string, top: number) => {
    // Nobody has to draw anew for it.
    all.set(server, { ...foldersOf(server), top });
};

export const useRows = (server: string): { rows: Row[]; folders: Folders } => {
    const folders = useFolders(server);
    return { rows: rowsOf(folders.lists, folders.open, folders.more, folders.wrong), folders };
};
/** Every file that was seen so far, for the command field. */
export function seenFiles(server: string): string[] {
    const found: string[] = [];
    for (const [folder, list] of foldersOf(server).lists) for (const one of list) if (!one.folder) found.push(join(folder, one.name));
    return found;
}
/** What a folder holds besides this one, or null when nobody looked. */
export const isThere = (server: string, folder: string, path: string) => foldersOf(server).lists.get(folder)?.some((one) => one.name === nameOf(path)) ?? null;
