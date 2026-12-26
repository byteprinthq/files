import { useSyncExternalStore } from 'react';

/** What the open editor can do, for the tabs and the command field, which stand outside of it. */
export interface Now {
    path: string;
    save: () => Promise<boolean>;
    toLine?: (line: number) => void;
}
let now: Now | null = null;
const listeners = new Set<() => void>();
export const setNow = (next: Now) => {
    now = next;
    listeners.forEach((listener) => listener());
    return () => {
        if (now !== next) return;
        now = null;
        listeners.forEach((listener) => listener());
    };
};
export const getNow = () => now;
export const useNow = () =>
    useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        () => now
    );
