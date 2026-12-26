import type { Entry } from '../formats/talk.ts';

export interface Row {
    name: string;
    path: string;
    folder: boolean;
    /** Its place in the archive; -1 for a folder that is only in the names of others. */
    at: number;
    size: number;
    modified: number | null;
    closed?: Entry['closed'];
}
/** What lies in one folder of an archive. Folders that have no entry of their own are there, too. */
export function inFolder(entries: Entry[], folder: string): Row[] {
    const start = folder ? `${folder}/` : '';
    const rows = new Map<string, Row>();
    entries.forEach((one, at) => {
        if (!one.path.startsWith(start) || one.path.length === start.length) return;
        const rest = one.path.slice(start.length);
        const cut = rest.indexOf('/');
        const name = cut < 0 ? rest : rest.slice(0, cut);
        if (!name) return;
        const known = rows.get(name);
        if (cut >= 0 || one.folder) {
            const row = known?.folder ? known : { name, path: start + name, folder: true, at: -1, size: 0, modified: null };
            row.size += one.size;
            rows.set(name, row);
        } else if (!known) rows.set(name, { ...one, name, at });
    });
    return [...rows.values()].sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}
/** Files whose name fits, from the whole archive. */
export const named = (entries: Entry[], text: string, most: number): Row[] => {
    const wanted = text.toLowerCase();
    const found: Row[] = [];
    for (const [at, one] of entries.entries()) {
        if (one.folder || !one.path.toLowerCase().includes(wanted)) continue;
        found.push({ ...one, name: one.path, at });
        if (found.length >= most) break;
    }
    return found;
};
