import { useSyncExternalStore } from 'react';

/** Files opened last, per server. They stay in this browser: nobody else needs to know. */
const key = (uuid: string) => `filesx.recent.${uuid}`;
const MOST = 6;
const none: string[] = [];
const read = new Map<string, { raw: string | null; paths: string[] }>();
const listeners = new Set<() => void>();

function recent(uuid: string): string[] {
    let raw: string | null = null;
    try {
        raw = localStorage.getItem(key(uuid));
    } catch {
        return none;
    }
    const known = read.get(uuid);
    if (known && known.raw === raw) return known.paths;
    let paths: string[] = none;
    try {
        const all: unknown = JSON.parse(raw ?? '[]');
        if (Array.isArray(all)) paths = all.filter((one): one is string => typeof one === 'string').slice(0, MOST);
    } catch {
        // Somebody else wrote there. It is written anew with the next file.
    }
    read.set(uuid, { raw, paths });
    return paths;
}

export function opened(uuid: string, path: string) {
    try {
        localStorage.setItem(key(uuid), JSON.stringify([path, ...recent(uuid).filter((one) => one !== path)].slice(0, MOST)));
    } catch {
        // No storage in this browser: then without.
    }
    listeners.forEach((listener) => listener());
}

export const useRecent = (uuid: string) =>
    useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        () => recent(uuid)
    );
