/** The tree as a list of lines. Only what can be seen is drawn, so ten thousand of them cost no more than thirty. */
export interface Entry {
    name: string;
    folder: boolean;
    link: boolean;
    size: number;
    modified: number;
}
export interface Row {
    path: string;
    name: string;
    folder: boolean;
    link: boolean;
    depth: number;
    open: boolean;
    /** There are more in this folder than are listed. */
    rest?: boolean;
    /** What is in this folder could not be asked for. */
    wrong?: boolean;
}

const words = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
/** Folders first, then by name, 2 before 10. */
export const arrange = (entries: readonly Entry[]): Entry[] => [...entries].sort((a, b) => Number(b.folder) - Number(a.folder) || words.compare(a.name, b.name));

let last: { lists: unknown; open: unknown; more: unknown; wrong: unknown; rows: Row[] } | null = null;
export function rowsOf(lists: ReadonlyMap<string, readonly Entry[]>, open: ReadonlySet<string>, more: ReadonlySet<string> = new Set(), wrong: ReadonlyMap<string, string> = new Map()): Row[] {
    if (last && last.lists === lists && last.open === open && last.more === more && last.wrong === wrong) return last.rows;
    const rows: Row[] = [];
    const walk = (folder: string, depth: number) => {
        for (const one of lists.get(folder) ?? []) {
            const path = folder ? `${folder}/${one.name}` : one.name;
            const shown = one.folder && open.has(path);
            rows.push({ path, name: one.name, folder: one.folder, link: one.link, depth, open: shown });
            if (!shown) continue;
            if (lists.has(path)) walk(path, depth + 1);
            else if (wrong.has(path)) rows.push({ path: `${path}/`, name: '', folder: false, link: false, depth: depth + 1, open: false, wrong: true });
        }
        if (more.has(folder)) rows.push({ path: `${folder}/`, name: '', folder: false, link: false, depth, open: false, rest: true });
    };
    walk('', 0);
    last = { lists, open, more, wrong, rows };
    return rows;
}

/** The lines to draw for a place in the scroll: from, up to. */
export const shownRows = (top: number, height: number, size: number, count: number, spare = 8): [number, number] => {
    const from = Math.max(0, Math.min(count, Math.floor(top / size) - spare));
    return [from, Math.min(count, Math.ceil((top + height) / size) + spare)];
};

/**
 * How well a file fits what somebody typed, higher is better, 0 is not at all. The letters have to come in this order; the beginning of a
 * word and letters in a row count more, and a hit in the name more than one in the folder.
 */
export function fits(path: string, wanted: string): number {
    if (!wanted) return 1;
    const low = path.toLowerCase();
    const want = wanted.toLowerCase();
    const name = low.lastIndexOf('/') + 1;
    const whole = low.indexOf(want, name);
    if (whole >= 0) return 1000 - Math.min(400, low.length - name) + (whole === name ? 500 : /[^\p{L}\p{N}]/u.test(low[whole - 1] ?? '') ? 250 : 0) + (low.length - name === want.length ? 500 : 0);
    if (low.includes(want)) return 500 - Math.min(300, low.length);
    let at = -1;
    let row = 0;
    let points = 0;
    for (const sign of want) {
        const next = low.indexOf(sign, at + 1);
        if (next < 0) return 0;
        row = next === at + 1 ? row + 1 : 0;
        points += row * 3 + (next === name || /[^\p{L}\p{N}]/u.test(low[next - 1] ?? '/') ? 6 : 0) + (next >= name ? 1 : 0);
        at = next;
    }
    return Math.max(1, points - Math.floor(low.length / 20));
}
