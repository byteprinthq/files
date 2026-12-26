import { openArchive, type Archive } from './archive.ts';
import { inflate, inHand, stop, Trouble, type Source } from './bytes.ts';
import { change, numbersOf, openNbt, valueOf, writeNbt, type Nbt, type Tag } from './nbt.ts';
import { Sqlite, type Cell } from './sqlite.ts';
import type { CellSeen, FromReader, Questions, TagSeen, ToReader, What } from './talk.ts';

/** Foreign files are taken apart here, away from the page: it goes on while this works, and ends it when it takes too long. */
const page = self as unknown as { postMessage(message: FromReader, move?: Transferable[]): void; onmessage: ((event: MessageEvent<ToReader>) => void) | null };
const CUT = 2000;
let source: Source = inHand(new Uint8Array());
let archive: Archive | null = null;
let nbt: Nbt | null = null;
let lite: Sqlite | null = null;
let pieces = 0;
const waiting = new Map<number, (bytes: Uint8Array | null) => void>();

const farSource = (size: number): Source => ({
    size,
    far: true,
    read: async (from, length) => {
        if (from < 0 || length < 0 || from + length > size) stop('broken');
        const all = new Uint8Array(length);
        const STEP = 4 * 1024 * 1024;
        for (let at = 0; at < length; at += STEP) {
            const part = Math.min(STEP, length - at);
            const piece = ++pieces;
            const bytes = await new Promise<Uint8Array | null>((resolve) => {
                waiting.set(piece, resolve);
                page.postMessage({ piece, from: from + at, length: part });
            });
            if (bytes?.length !== part) stop('changed');
            all.set(bytes as Uint8Array, at);
        }
        return all;
    },
});

const now = <T>(one: T | null): T => one ?? stop('broken');
const tagAt = (way: number[]): Tag => way.reduce<Tag>((tag, at) => tag.tags?.[at] ?? stop('broken'), now(nbt).root);
const seen = (tag: Tag, at: number): TagSeen => {
    const value = valueOf(now(nbt), tag);
    return { at, name: tag.name, kind: tag.kind, value, count: tag.tags?.length ?? tag.count ?? null };
};
const hex = (bytes: Uint8Array) => Array.from(bytes, (one) => one.toString(16).padStart(2, '0')).join(' ');
const cell = (value: Cell): CellSeen => {
    if (value === null) return { kind: 'null', text: '' };
    if (value instanceof Uint8Array) return { kind: 'blob', size: value.length, text: hex(value.subarray(0, 24)) };
    if (typeof value === 'string') return { kind: 'text', text: value.slice(0, CUT), ...(value.length > CUT ? { cut: true } : {}) };
    return { kind: 'number', text: String(value) };
};

const answers: { [Name in What]: (ask: Questions[Name]['ask']) => Promise<Questions[Name]['answer']> | Questions[Name]['answer'] } = {
    archive: async () => {
        archive = await openArchive(source);
        return archive.entries.map(({ path, folder, size, modified, closed }) => ({ path, folder, size, modified, closed }));
    },
    take: ({ at, most }) => now(archive).entries[at].take(most),
    nbt: async () => {
        nbt = await openNbt(await source.read(0, source.size));
        return { pack: nbt.pack, little: nbt.little, root: seen(nbt.root, 0) };
    },
    tags: ({ way, from, most }) => (tagAt(way).tags ?? []).slice(from, from + most).map((tag, i) => seen(tag, from + i)),
    numbers: ({ way, most }) => numbersOf(now(nbt), tagAt(way), most),
    find: ({ text, most }) => {
        const wanted = text.toLowerCase();
        const found: Questions['find']['answer'] = [];
        const look = (tag: Tag, way: number[], names: string[]) => {
            for (const [i, one] of (tag.tags ?? []).entries()) {
                if (found.length >= most) return;
                const here = [...names, one.name ?? String(i)];
                if (one.name?.toLowerCase().includes(wanted) || (!one.tags && one.count === undefined && valueOf(now(nbt), one).toLowerCase().includes(wanted))) found.push({ way: [...way, i], names: here, tag: seen(one, i) });
                if (one.tags) look(one, [...way, i], here);
            }
        };
        look(now(nbt).root, [], []);
        return found;
    },
    change: ({ way, typed }) => {
        const fresh = change(now(nbt), tagAt(way), typed);
        if (!fresh) return null;
        nbt = fresh;
        return seen(tagAt(way), way.at(-1) ?? 0);
    },
    written: () => writeNbt(now(nbt)),
    sqlite: async ({ wal }) => {
        lite = await Sqlite.open(source, wal);
        const { tables, others, wal: used } = lite.about;
        return { tables: tables.map(({ name, columns, sql }) => ({ name, columns, sql })), others, wal: used };
    },
    rows: async ({ table, from, most, text }) => {
        const wanted = text.toLowerCase();
        const hit = (value: Cell) => value !== null && !(value instanceof Uint8Array) && String(value).toLowerCase().includes(wanted);
        // A search looks for some seconds and then shows what there is; the page can go on from there.
        const { rows, next, seen } = await now(lite).rows(now(lite).about.tables[table] ?? stop('broken'), from, most, wanted ? (row) => row.cells.some(hit) : undefined, wanted ? performance.now() + 4000 : undefined);
        return { rows: rows.map(({ id, cells }) => ({ id: id === null ? null : String(id), cells: cells.map(cell) })), next, seen };
    },
    total: ({ table }) => now(lite).total(now(lite).about.tables[table] ?? stop('broken')),
    gunzip: async ({ most }) => inflate(await source.read(0, source.size), 'gzip', most),
};

page.onmessage = async ({ data }) => {
    if ('piece' in data) {
        waiting.get(data.piece)?.(data.bytes);
        waiting.delete(data.piece);
    } else if ('far' in data) source = farSource(data.far);
    else if ('bytes' in data) source = inHand(data.bytes);
    else {
        const { id, what, ask } = data;
        try {
            const answer = await (answers[what] as (ask: unknown) => unknown)(ask);
            page.postMessage({ id, answer });
        } catch (error) {
            page.postMessage({ id, reason: error instanceof Trouble ? error.reason : 'broken' });
        }
    }
};
