/** What changed between two texts, line by line. */
export interface Row {
    kind: 'same' | 'gone' | 'new';
    /** Line numbers, counted from 1. */
    left?: number;
    right?: number;
    text: string;
}
export interface Pair {
    left?: Row;
    right?: Row;
}
export type Part = { same: true; pairs: Pair[] } | { same: false; pairs: Pair[] };

export const linesOf = (text: string) => {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    // The end of the last line is not a line of its own.
    if (lines.length > 1 && lines.at(-1) === '') lines.pop();
    return text === '' ? [] : lines;
};

/** Myers' shortest edit. Beyond `most` steps two texts have nothing in common that would help a reader. */
export function compare(before: string[], after: string[], most = 3000): Row[] {
    let start = 0;
    while (start < before.length && start < after.length && before[start] === after[start]) start++;
    let end = 0;
    while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;

    const rows: Row[] = [];
    for (let i = 0; i < start; i++) rows.push({ kind: 'same', left: i + 1, right: i + 1, text: before[i] });
    rows.push(...middle(before.slice(start, before.length - end), after.slice(start, after.length - end), start, most));
    for (let i = end; i > 0; i--) rows.push({ kind: 'same', left: before.length - i + 1, right: after.length - i + 1, text: before[before.length - i] });
    return rows;
}

function middle(a: string[], b: string[], from: number, most: number): Row[] {
    const gone = (i: number): Row => ({ kind: 'gone', left: from + i + 1, text: a[i] });
    const fresh = (i: number): Row => ({ kind: 'new', right: from + i + 1, text: b[i] });
    const all = () => [...a.map((_, i) => gone(i)), ...b.map((_, i) => fresh(i))];
    if (!a.length || !b.length) return all();

    const trace: Int32Array[] = [];
    const limit = Math.min(a.length + b.length, most);
    let reach = new Int32Array(2 * limit + 3);
    const zero = limit + 1;
    let found = -1;
    for (let d = 0; d <= limit && found < 0; d++) {
        // Only the part that this step can touch is kept, or long files would need gigabytes.
        trace.push(reach.slice(zero - d - 1, zero + d + 2));
        for (let k = -d; k <= d; k += 2) {
            let x = k === -d || (k !== d && reach[zero + k - 1] < reach[zero + k + 1]) ? reach[zero + k + 1] : reach[zero + k - 1] + 1;
            while (x < a.length && x - k < b.length && a[x] === b[x - k]) x++;
            reach[zero + k] = x;
            if (x >= a.length && x - k >= b.length) {
                found = d;
                break;
            }
        }
    }
    if (found < 0) return all();

    const rows: Row[] = [];
    let x = a.length;
    let y = b.length;
    for (let d = found; d >= 0; d--) {
        const v = trace[d];
        const at = (k: number) => v[k + d + 1];
        const k = x - y;
        const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
        const px = d === 0 ? 0 : down ? at(k + 1) : at(k - 1);
        const py = d === 0 ? 0 : px - (down ? k + 1 : k - 1);
        while (x > px && y > py && a[x - 1] === b[y - 1]) {
            rows.push({ kind: 'same', left: from + x, right: from + y, text: a[x - 1] });
            x--;
            y--;
        }
        if (d === 0) break;
        if (down) rows.push(fresh(--y));
        else rows.push(gone(--x));
    }
    return rows.reverse();
}

/** Two columns: what went away beside what came instead. */
export function pairs(rows: Row[]): Pair[] {
    const all: Pair[] = [];
    for (let i = 0; i < rows.length; ) {
        if (rows[i].kind === 'same') {
            all.push({ left: rows[i], right: rows[i] });
            i++;
            continue;
        }
        const left: Row[] = [];
        const right: Row[] = [];
        for (; i < rows.length && rows[i].kind !== 'same'; i++) (rows[i].kind === 'gone' ? left : right).push(rows[i]);
        for (let n = 0; n < Math.max(left.length, right.length); n++) all.push({ left: left[n], right: right[n] });
    }
    return all;
}

/** Long stretches without a change are folded, with a few lines left around each change. */
export function fold(all: Pair[], around = 3): Part[] {
    const near = new Uint8Array(all.length);
    all.forEach((pair, i) => {
        if (pair.left !== pair.right) near.fill(1, Math.max(0, i - around), i + around + 1);
    });
    const parts: Part[] = [];
    for (let i = 0; i < all.length; ) {
        let j = i;
        while (j < all.length && near[j] === near[i]) j++;
        // Folding two lines away saves nothing.
        const same = !near[i] && j - i > 4;
        const last = parts.at(-1);
        if (!same && last && !last.same) last.pairs.push(...all.slice(i, j));
        else parts.push({ same, pairs: all.slice(i, j) });
        i = j;
    }
    return parts;
}
