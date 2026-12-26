import { useSyncExternalStore } from 'react';

/** The dialog that is open. The menu that asks for it closes at once, so it is kept out here. */
export type Ask =
    | { kind: 'rename'; folder: string; names: readonly string[]; there: ReadonlySet<string> }
    | { kind: 'template'; folder: string; there: ReadonlySet<string> }
    | { kind: 'preview'; path: string }
    | { kind: 'go'; beside?: boolean }
    | { kind: 'share'; path: string }
    | { kind: 'large'; folder: string };

let open: Ask | null = null;
const listeners = new Set<() => void>();
export const ask = (next: Ask | null) => {
    open = next;
    listeners.forEach((listener) => listener());
};
export const useAsk = () =>
    useSyncExternalStore(
        (listener) => {
            listeners.add(listener);
            return () => void listeners.delete(listener);
        },
        () => open
    );
