import { usePanelLocation } from '@pterodactyl/sdk';
import { useSyncExternalStore } from 'react';
import { clean } from '../paths';

/** The panel's own file pages keep the path behind the # of the address. Our router hook does not tell it, so the list says when it changed. */
const listeners = new Set<() => void>();
let said = '';
export const setPlace = (place: string) => {
    if (place === said) return;
    said = place;
    listeners.forEach((listener) => listener());
};
const read = () => {
    try {
        return clean(decodeURIComponent(location.hash.slice(1)));
    } catch {
        return '';
    }
};
const listen = (listener: () => void) => {
    listeners.add(listener);
    window.addEventListener('hashchange', listener);
    window.addEventListener('popstate', listener);
    return () => {
        listeners.delete(listener);
        window.removeEventListener('hashchange', listener);
        window.removeEventListener('popstate', listener);
    };
};
export function usePlace(): string {
    // Draws anew with every step of the router.
    usePanelLocation();
    return useSyncExternalStore(listen, read);
}
