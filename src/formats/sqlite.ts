import { stop, view, type Source } from './bytes.ts';

/**
 * Reads SQLite files without SQL: the tables, their lines in order, and a search through them. Written after the public description of the
 * file format (sqlite.org/fileformat2.html). Nothing here writes. What a running program has put into the file beside (-wal) is seen, too.
 */
export type Cell = null | bigint | number | string | Uint8Array;
export interface Row {
    id: bigint | null;
    cells: Cell[];
}
export interface TableOf {
    name: string;
    columns: string[];
    root: number;
    /** `index`: a table without row numbers, kept like an index. */
    shape: 'rows' | 'index';
    /** The column that is the row number itself. */
    alias: number;
    /** For `index`: which column stands where in the file. */
    order: number[];
    sql: string;
}
export interface Database {
    tables: TableOf[];
    /** Things that are there and hold no lines of their own: views, and tables made by a module. */
    others: string[];
    wal: boolean;
    size: number;
    pageSize: number;
}
/** Where reading stopped: the pages on the way down and the place in each. */
export type Place = [page: number, cell: number][];

const CACHE = 4000;
const CELL = 4 * 1024 * 1024;

export class Sqlite {
    private pages = new Map<number, Uint8Array>();
    private source: Source;
    private wal: Map<number, Uint8Array>;
    private page = 0;
    private usable = 0;
    private count = 0;
    private text: TextDecoder = new TextDecoder();
    about!: Database;

    private constructor(source: Source, wal: Map<number, Uint8Array>) {
        this.source = source;
        this.wal = wal;
    }

    static async open(source: Source, wal: Uint8Array | null = null): Promise<Sqlite> {
        if (source.size < 100) stop('other_kind');
        const first = await source.read(0, 100);
        if (new TextDecoder('latin1').decode(first.subarray(0, 16)) !== 'SQLite format 3\0') stop('other_kind');
        const size = view(first).getUint16(16) === 1 ? 65536 : view(first).getUint16(16);
        if (size < 512 || size & (size - 1)) stop('broken');
        const frames = wal ? readWal(wal, size) : new Map<number, Uint8Array>();
        const one = new Sqlite(source, frames);
        one.page = size;
        const head = await one.read(1);
        one.usable = size - head[20];
        if (one.usable < 480) stop('broken');
        one.count = Math.max(Math.floor(source.size / size), ...frames.keys());
        const code = view(head).getUint32(56);
        one.text = new TextDecoder(code === 2 ? 'utf-16le' : code === 3 ? 'utf-16be' : 'utf-8');
        await one.schema(frames.size > 0);
        return one;
    }

    private async read(number: number): Promise<Uint8Array> {
        const known = this.wal.get(number) ?? this.pages.get(number);
        if (known) return known;
        if (number < 1 || (this.count && number > this.count)) stop('broken');
        const from = (number - 1) * this.page;
        // A far file is read some pages ahead: a table mostly lies in a row.
        const many = this.source.far ? Math.max(1, Math.min(Math.ceil(65536 / this.page), Math.floor((this.source.size - from) / this.page))) : 1;
        const bytes = await this.source.read(from, many * this.page);
        if (this.pages.size > CACHE) this.pages.clear();
        for (let i = 0; i < many; i++) this.pages.set(number + i, bytes.subarray(i * this.page, (i + 1) * this.page));
        return bytes.subarray(0, this.page);
    }

    private async schema(wal: boolean) {
        const tables: TableOf[] = [];
        const others: string[] = [];
        let place: Place | null = null;
        do {
            const { rows, next }: { rows: Row[]; next: Place | null } = await this.rows({ name: '', columns: ['type', 'name', 'tbl_name', 'rootpage', 'sql'], root: 1, shape: 'rows', alias: -1, order: [], sql: '' }, place, 500);
            for (const { cells } of rows) {
                const [type, name, , root, sql] = cells;
                if (typeof name !== 'string' || (type !== 'table' && type !== 'view')) continue;
                const page = Number(root ?? 0);
                if (type === 'view' || !page || typeof sql !== 'string') others.push(name);
                else tables.push(describe(name, page, sql));
                if (tables.length > 5000) stop('too_many');
            }
            place = next;
        } while (place);
        tables.sort((a, b) => a.name.localeCompare(b.name));
        this.about = { tables, others, wal, size: this.source.size, pageSize: this.page };
    }

    /** The next lines from a place on, null is the beginning. `next` is null after the last one. */
    async rows(table: TableOf, from: Place | null, most: number, take: (row: Row) => boolean = () => true, until = Number.POSITIVE_INFINITY): Promise<{ rows: Row[]; next: Place | null; seen: number }> {
        const way: Place = from ? from.map(([page, cell]) => [page, cell]) : [[table.root, 0]];
        const rows: Row[] = [];
        let seen = 0;
        let steps = 0;
        while (way.length) {
            if (rows.length >= most || (seen % 64 === 0 && performance.now() > until)) return { rows, next: way, seen };
            // A file can lead round in a circle. No table has more pages than the file.
            if (way.length > 40 || ++steps > 10_000_000) stop('broken');
            const here = way[way.length - 1];
            const [number] = here;
            const page = await this.read(number);
            const at = number === 1 ? 100 : 0;
            const data = view(page);
            const kind = page[at];
            const inner = kind === 5 || kind === 2;
            if (!inner && kind !== 13 && kind !== 10) stop('broken');
            if ((table.shape === 'rows') !== (kind === 5 || kind === 13)) stop('broken');
            const cells = data.getUint16(at + 3);
            const list = at + (inner ? 12 : 8);
            if (list + cells * 2 > page.length) stop('broken');
            const cellAt = (i: number) => {
                const place = data.getUint16(list + i * 2);
                return place < list || place + 4 > page.length ? stop('broken') : place;
            };
            if (kind === 13) {
                if (here[1] >= cells) {
                    way.pop();
                    continue;
                }
                const place = cellAt(here[1]++);
                const [size, a] = this.varint(page, place);
                const [id, b] = this.varint(page, a);
                const row = this.shape(table, await this.payload(page, b, Number(size), true), BigInt.asIntN(64, id));
                seen++;
                if (take(row)) rows.push(row);
            } else if (kind === 5) {
                if (here[1] > cells) {
                    way.pop();
                    continue;
                }
                const i = here[1]++;
                way.push([i === cells ? data.getUint32(at + 8) : data.getUint32(cellAt(i)), 0]);
            } else {
                // A table kept like an index has lines in its inner pages, too: child, line, child, line, child.
                const last = inner ? cells * 2 : cells - 1;
                if (here[1] > last) {
                    way.pop();
                    continue;
                }
                const i = here[1]++;
                if (inner && i % 2 === 0) {
                    way.push([i / 2 === cells ? data.getUint32(at + 8) : data.getUint32(cellAt(i / 2)), 0]);
                    continue;
                }
                const place = cellAt(inner ? (i - 1) / 2 : i) + (inner ? 4 : 0);
                const [size, a] = this.varint(page, place);
                const row = this.shape(table, await this.payload(page, a, Number(size), false), null);
                seen++;
                if (take(row)) rows.push(row);
            }
        }
        return { rows, next: null, seen };
    }

    /** How many lines there are. Only for a file that is here: every page of the table is looked at. */
    async total(table: TableOf): Promise<number | null> {
        if (this.source.far) return null;
        const until = performance.now() + 1500;
        const queue = [table.root];
        let sum = 0;
        for (let i = 0; i < queue.length; i++) {
            if (queue.length > this.count || (i % 256 === 0 && performance.now() > until)) return null;
            const page = await this.read(queue[i]);
            const at = queue[i] === 1 ? 100 : 0;
            const data = view(page);
            const cells = data.getUint16(at + 3);
            const inner = page[at] === 5 || page[at] === 2;
            if (page[at] !== 5) sum += cells;
            if (!inner) continue;
            if (at + 12 + cells * 2 > page.length) stop('broken');
            for (let n = 0; n < cells; n++) {
                const place = data.getUint16(at + 12 + n * 2);
                if (place + 4 > page.length) stop('broken');
                queue.push(data.getUint32(place));
            }
            queue.push(data.getUint32(at + 8));
        }
        return sum;
    }

    private varint(bytes: Uint8Array, at: number): [bigint, number] {
        let value = 0n;
        for (let i = 0; i < 9; i++) {
            const one = bytes[at + i];
            if (one === undefined) stop('broken');
            if (i === 8) return [(value << 8n) | BigInt(one), at + 9];
            value = (value << 7n) | BigInt(one & 127);
            if (one < 128) return [value, at + i + 1];
        }
        return stop('broken');
    }

    /** What a line holds: the start in its page, the rest in a chain of others. */
    private async payload(page: Uint8Array, at: number, size: number, leaf: boolean): Promise<Uint8Array> {
        const { usable } = this;
        const most = leaf ? usable - 35 : Math.floor(((usable - 12) * 64) / 255) - 23;
        if (size <= most) return at + size > page.length ? stop('broken') : page.subarray(at, at + size);
        if (size > this.source.size + this.wal.size * this.page) stop('broken');
        const least = Math.floor(((usable - 12) * 32) / 255) - 23;
        const fits = least + ((size - least) % (usable - 4));
        const here = fits <= most ? fits : least;
        if (at + here + 4 > page.length) stop('broken');
        // More than anybody wants to see. The first part shows what it is.
        const wanted = Math.min(size, CELL);
        const all = new Uint8Array(size > CELL ? wanted : size);
        all.set(page.subarray(at, at + Math.min(here, all.length)));
        let filled = here;
        let next = view(page).getUint32(at + here);
        while (filled < all.length) {
            if (!next) stop('broken');
            const more = await this.read(next);
            const part = more.subarray(4, 4 + Math.min(usable - 4, all.length - filled));
            all.set(part, filled);
            filled += part.length;
            next = view(more).getUint32(0);
        }
        return all;
    }

    private shape(table: TableOf, record: Uint8Array, id: bigint | null): Row {
        const found = this.record(record);
        const cells: Cell[] = table.columns.map((_, i) => found[table.shape === 'index' ? table.order[i] : i] ?? null);
        if (id !== null && table.alias >= 0) cells[table.alias] = id;
        return { id, cells };
    }

    private record(bytes: Uint8Array): Cell[] {
        const [head, first] = this.varint(bytes, 0);
        const data = view(bytes);
        const cells: Cell[] = [];
        let at = first;
        let body = Number(head);
        if (body > bytes.length) stop('broken');
        while (at < Number(head)) {
            const [code, next] = this.varint(bytes, at);
            at = next;
            const kind = Number(code);
            const size = kind >= 12 ? (kind - (kind % 2 ? 13 : 12)) / 2 : ([0, 1, 2, 3, 4, 6, 8, 8, 0, 0][kind] ?? stop('broken'));
            const cut = body + size > bytes.length;
            // Cut on purpose above, so a text ends early. Anything else that is too short is no whole line.
            if (cut && bytes.length < CELL) stop('broken');
            if (kind === 0) cells.push(null);
            else if (kind === 8) cells.push(0n);
            else if (kind === 9) cells.push(1n);
            else if (cut && kind < 12) cells.push(null);
            else if (kind === 7) cells.push(data.getFloat64(body));
            else if (kind < 7) {
                let value = BigInt(data.getInt8(body));
                for (let i = 1; i < size; i++) value = (value << 8n) | BigInt(bytes[body + i]);
                cells.push(value);
            } else {
                const part = bytes.subarray(body, body + size);
                cells.push(kind % 2 ? this.text.decode(part) : part);
            }
            body += size;
            if (cells.length > 33_000) stop('too_many');
        }
        return cells;
    }
}

/** The pages that were written and are not in the file yet: all up to the last finished change. */
function readWal(bytes: Uint8Array, page: number): Map<number, Uint8Array> {
    const found = new Map<number, Uint8Array>();
    if (bytes.length < 32) return found;
    const data = view(bytes);
    const magic = data.getUint32(0);
    if ((magic & 0xfffffffe) >>> 0 !== 0x377f0682 || (data.getUint32(8) === 1 ? 65536 : data.getUint32(8)) !== page) return found;
    const little = (magic & 1) === 0;
    let a = 0;
    let b = 0;
    const add = (from: number, to: number) => {
        for (let i = from; i < to; i += 8) {
            a = (a + data.getUint32(i, little) + b) >>> 0;
            b = (b + data.getUint32(i + 4, little) + a) >>> 0;
        }
    };
    add(0, 24);
    if (a !== data.getUint32(24) || b !== data.getUint32(28)) return found;
    const waiting = new Map<number, Uint8Array>();
    for (let at = 32; at + 24 + page <= bytes.length; at += 24 + page) {
        if (data.getUint32(at + 8) !== data.getUint32(16) || data.getUint32(at + 12) !== data.getUint32(20)) break;
        add(at, at + 8);
        add(at + 24, at + 24 + page);
        if (a !== data.getUint32(at + 16) || b !== data.getUint32(at + 20)) break;
        waiting.set(data.getUint32(at), bytes.subarray(at + 24, at + 24 + page));
        // The end of a change. What comes after without one never happened.
        if (data.getUint32(at + 4)) {
            for (const [number, one] of waiting) found.set(number, one);
            waiting.clear();
        }
    }
    return found;
}

/** The columns out of the text a table was made with. */
export function describe(name: string, root: number, sql: string): TableOf {
    const words = split(sql);
    const open = words.indexOf('(');
    const parts: string[][] = [[]];
    let depth = 0;
    let i = open;
    for (; i < words.length && open >= 0; i++) {
        const word = words[i];
        if (word === '(' && ++depth === 1) continue;
        if (word === ')' && --depth === 0) break;
        if (word === ',' && depth === 1) parts.push([]);
        else parts[parts.length - 1].push(word);
    }
    const index = words.slice(i + 1).join(' ').toUpperCase().includes('WITHOUT ROWID');
    const columns: string[] = [];
    const keys: string[] = [];
    let alias = -1;
    for (const part of parts) {
        const first = part[0]?.toUpperCase();
        if (!first) continue;
        const bare = /^[A-Z]+$/.test(part[0].toUpperCase()) && !/^["'`[]/.test(part[0]);
        if (bare && ['CONSTRAINT', 'PRIMARY', 'UNIQUE', 'CHECK', 'FOREIGN'].includes(first)) {
            const at = part.findIndex((one, n) => one.toUpperCase() === 'PRIMARY' && part[n + 1]?.toUpperCase() === 'KEY');
            if (at < 0) continue;
            const list = part.slice(at + 3, part.indexOf(')', at));
            keys.push(...list.join('\n').split('\n,\n').map((one) => plain(one.split('\n')[0])));
            continue;
        }
        const up = part.map((one) => one.toUpperCase());
        const primary = up.findIndex((one, n) => one === 'PRIMARY' && up[n + 1] === 'KEY');
        if (primary > 0) {
            keys.push(plain(part[0]));
            if (up[1] === 'INTEGER' && primary === 2 && up[4] !== 'DESC') alias = columns.length;
        }
        // Columns that are only calculated are not in the file.
        if (up.includes('GENERATED') || (up.includes('AS') && up[up.indexOf('AS') + 1] === '(')) {
            if (!up.includes('STORED')) continue;
        }
        columns.push(plain(part[0]));
    }
    const low = columns.map((one) => one.toLowerCase());
    if (alias < 0 && !index && keys.length === 1) {
        const at = low.indexOf(keys[0].toLowerCase());
        const type = parts.find((part) => part[0] && plain(part[0]).toLowerCase() === keys[0].toLowerCase())?.[1];
        if (at >= 0 && type?.toUpperCase() === 'INTEGER') alias = at;
    }
    // Without row numbers the key stands first, then the others as they were written.
    const first = [...new Set(keys.map((one) => low.indexOf(one.toLowerCase())).filter((one) => one >= 0))];
    const stored = [...first, ...columns.map((_, n) => n).filter((n) => !first.includes(n))];
    return { name, columns, root, shape: index ? 'index' : 'rows', alias: index ? -1 : alias, order: columns.map((_, n) => stored.indexOf(n)), sql };
}
const plain = (word = '') => {
    const pairs: Record<string, string> = { '"': '"', "'": "'", '`': '`', '[': ']' };
    const end = pairs[word[0]];
    return end && word.endsWith(end) ? word.slice(1, -1).replaceAll(end + end, end) : word;
};
const split = (sql: string): string[] => sql.slice(0, 1_000_000).match(/--[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"]|"")*"|'(?:[^']|'')*'|`(?:[^`]|``)*`|\[[^\]]*\]|[(),]|[^\s(),"'`[]+/g)?.filter((one) => !one.startsWith('--') && !one.startsWith('/*')) ?? [];
