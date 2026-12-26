import { usePanelNavigate, useServerPermission, type PanelDestination } from '@pterodactyl/sdk';
import { useCallback } from 'react';
import { toFile, type About } from '../api';
import { ask } from '../ask';
import { kindOf } from './kinds';
import { leave } from './leave';

/** The page of ours that shows what is no plain text. */
export const toView = (id: string, path: string, how?: 'end'): PanelDestination => ({ extension: 'files', screen: 'view', params: { id }, search: { file: path, ...(how ? { how } : {}) } });

/** Where a file opens, or null when nothing here can show it. `tail`: the end of a text that is too large for the editor. */
export function placeOf(id: string, path: string, about: About | undefined, size = 0): PanelDestination | null {
    const kind = kindOf(path);
    if (!kind) return null;
    if (kind === 'text') return size > (about?.edit ?? 4 * 1024 * 1024) && about?.parts.tail ? toView(id, path, 'end') : toFile(id, path);
    return about?.parts.open ? toView(id, path) : kind === 'other' ? toFile(id, path) : null;
}

/** Opens a file the way the panel does it. Text that is not saved yet stays with its tab. */
export function useOpenFile(id: string, about: About | undefined) {
    const navigate = usePanelNavigate();
    const reads = useServerPermission('file.read-content');
    return useCallback(
        async (path: string, size?: number): Promise<boolean> => {
            const place = reads ? placeOf(id, path, about, size) : null;
            if (!place) {
                if (reads && about?.parts.preview && kindOf(path) === 'picture') {
                    ask({ kind: 'preview', path });
                    return true;
                }
                return false;
            }
            if (!(await leave())) return true;
            await navigate(place);
            return true;
        },
        [id, about, reads, navigate]
    );
}
