import { asText, crc32, inflate, inHand, sniff, stop, Trouble, view, type Source } from './bytes.ts';

/** A file or folder inside an archive. Its name is only shown and never used as a way: see `safe`. */
export interface Inside {
    path: string;
    folder: boolean;
    size: number;
    modified: number | null;
    /** Cannot be taken out, and why. */
    closed?: 'crypted' | 'method' | 'link';
    take(most: number): Promise<Uint8Array>;
}
export interface Archive {
    kind: 'zip' | 'tar';
    entries: Inside[];
}
const ENTRIES = 200_000;
const DIRECTORY = 64 * 1024 * 1024;
/** What a tar.gz may be unpacked: it has to be here as a whole, there is no way to jump in it. */
const UNPACKED = 512 * 1024 * 1024;

export async function openArchive(source: Source): Promise<Archive> {
    const head = await source.read(0, Math.min(source.size, 512));
    const kind = sniff(head);
    if (kind === 'zip') return { kind: 'zip', entries: await zip(source) };
    if (kind === 'gzip') {
        if (source.far && source.size > 128 * 1024 * 1024) stop('too_big');
        const bytes = await inflate(await source.read(0, source.size), 'gzip', UNPACKED);
        if (sniff(bytes.subarray(0, 512)) !== 'tar') stop('other_kind');
        return { kind: 'tar', entries: await tar(inHand(bytes)) };
    }
    if (kind === 'tar') return { kind: 'tar', entries: await tar(source) };
    // A zip may have a program or a script in front of it.
    try {
        return { kind: 'zip', entries: await zip(source) };
    } catch (error) {
        if (error instanceof Trouble && error.reason === 'broken') stop('other_kind');
        throw error;
    }
}

/** The way a file from an archive gets on the server: below the folder somebody chose, or not at all. */
export function safe(path: string): string | null {
    if (/[\\\x00-\x1f\x7f]/.test(path) || /^[a-z]:/i.test(path)) return null;
    const parts = path.replace(/^\/+/, '').split('/').filter((part) => part !== '' && part !== '.');
    if (!parts.length || path.startsWith('/') || parts.some((part) => part === '..' || new TextEncoder().encode(part).length > 255)) return null;
    return parts.join('/');
}

const old = new TextDecoder('windows-1252');
async function zip(source: Source): Promise<Inside[]> {
    const { size } = source;
    if (size < 22) stop('broken');
    const tail = await source.read(Math.max(0, size - 65_557), Math.min(size, 65_557));
    const base = size - tail.length;
    let end = -1;
    for (let i = tail.length - 22; i >= 0; i--)
        if (tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 5 && tail[i + 3] === 6 && i + 22 + (tail[i + 20] | (tail[i + 21] << 8)) <= tail.length) {
            end = i;
            break;
        }
    if (end < 0) stop('broken');
    const last = view(tail);
    let count = last.getUint16(end + 10, true);
    let length = last.getUint32(end + 12, true);
    let from = last.getUint32(end + 16, true);
    // Where the directory really ends. What stands before the archive moves every place in it.
    let place = base + end;
    if (count === 0xffff || length === 0xffffffff || from === 0xffffffff) {
        if (end < 20 || last.getUint32(end - 20, true) !== 0x07064b50) stop('broken');
        const at = Number(last.getBigUint64(end - 12, true));
        const big = view(await source.read(at, 56));
        if (big.getUint32(0, true) !== 0x06064b50) stop('broken');
        count = Number(big.getBigUint64(32, true));
        length = Number(big.getBigUint64(40, true));
        from = Number(big.getBigUint64(48, true));
        place = at;
    }
    if (count > ENTRIES) stop('too_many');
    if (length > DIRECTORY) stop('too_big');
    const shift = place - length - from;
    if (shift < 0) stop('broken');
    const bytes = await source.read(from + shift, length);
    const data = view(bytes);
    const entries: Inside[] = [];
    for (let at = 0; at + 46 <= bytes.length && entries.length < count; ) {
        if (data.getUint32(at, true) !== 0x02014b50) stop('broken');
        const flags = data.getUint16(at + 8, true);
        const method = data.getUint16(at + 10, true);
        const crc = data.getUint32(at + 16, true);
        const [names, extras, remark] = [data.getUint16(at + 28, true), data.getUint16(at + 30, true), data.getUint16(at + 32, true)];
        let packed = data.getUint32(at + 20, true);
        let full = data.getUint32(at + 24, true);
        let offset = data.getUint32(at + 42, true);
        const next = at + 46 + names + extras + remark;
        if (next > bytes.length) stop('broken');
        const raw = bytes.subarray(at + 46, at + 46 + names);
        const path = asText(raw) ?? old.decode(raw);
        for (let extra = at + 46 + names; extra + 4 <= at + 46 + names + extras; ) {
            const long = data.getUint16(extra + 2, true);
            if (data.getUint16(extra, true) === 1 && extra + 4 + long <= bytes.length) {
                let field = extra + 4;
                const ends = field + long;
                const big = () => {
                    if (field + 8 > ends) stop('broken');
                    field += 8;
                    return Number(data.getBigUint64(field - 8, true));
                };
                if (full === 0xffffffff) full = big();
                if (packed === 0xffffffff) packed = big();
                if (offset === 0xffffffff) offset = big();
            }
            extra += 4 + long;
        }
        const [time, day] = [data.getUint16(at + 12, true), data.getUint16(at + 14, true)];
        const folder = path.endsWith('/');
        const link = data.getUint8(at + 5) === 3 && ((data.getUint32(at + 38, true) >>> 28) & 15) === 10;
        entries.push({
            path: folder ? path.slice(0, -1) : path,
            folder,
            size: full,
            modified: day ? new Date(1980 + (day >> 9), ((day >> 5) & 15) - 1, day & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2).getTime() / 1000 : null,
            closed: flags & 1 ? 'crypted' : link ? 'link' : method !== 0 && method !== 8 ? 'method' : undefined,
            take: async (most) => {
                if (flags & 1) stop('crypted');
                if (method !== 0 && method !== 8) stop('method');
                if (full > most || packed > most) stop('too_big');
                const start = offset + shift;
                const own = view(await source.read(start, 30));
                if (own.getUint32(0, true) !== 0x04034b50) stop('broken');
                const inside = await source.read(start + 30 + own.getUint16(26, true) + own.getUint16(28, true), packed);
                // Never more than the archive itself promised.
                const out = method === 0 ? inside : await inflate(inside, 'deflate-raw', full);
                if (out.length !== full || crc32(out) !== crc) stop('broken');
                return out;
            },
        });
        at = next;
    }
    return entries;
}

async function tar(source: Source): Promise<Inside[]> {
    const entries: Inside[] = [];
    const until = performance.now() + 20_000;
    let long: string | null = null;
    let wide: number | null = null;
    // From the node it comes in larger pieces, so that not each header is a question of its own.
    const STEP = 256 * 1024;
    let window: { from: number; bytes: Uint8Array } = { from: 0, bytes: new Uint8Array() };
    const read = async (from: number, length: number) => {
        if (from < window.from || from + length > window.from + window.bytes.length) window = { from, bytes: await source.read(from, Math.min(source.size - from, Math.max(length, source.far ? STEP : length))) };
        const found = window.bytes.subarray(from - window.from, from - window.from + length);
        return found.length === length ? found : stop('broken');
    };
    const word = (bytes: Uint8Array) => {
        const zero = bytes.indexOf(0);
        const part = zero < 0 ? bytes : bytes.subarray(0, zero);
        return asText(part) ?? old.decode(part);
    };
    const number = (bytes: Uint8Array): number => {
        if (bytes[0] & 0x80) return bytes.slice(1).reduce((sum, one) => sum * 256 + one, 0);
        const said = word(bytes).trim();
        return said === '' ? 0 : /^[0-7]+$/.test(said) ? Number.parseInt(said, 8) : stop('broken');
    };
    for (let at = 0; at + 512 <= source.size; ) {
        const head = await read(at, 512);
        if (head.every((one) => one === 0)) break;
        let sum = 256;
        for (let i = 0; i < 512; i++) if (i < 148 || i > 155) sum += head[i];
        if (number(head.subarray(148, 156)) !== sum) stop('broken');
        const size = wide ?? number(head.subarray(124, 136));
        const kind = String.fromCharCode(head[156]);
        const start = at + 512;
        if (!Number.isSafeInteger(size) || start + size > source.size) stop('broken');
        if ('LKxg'.includes(kind)) {
            if (size > 1024 * 1024) stop('too_big');
            const said = await read(start, size);
            if (kind === 'L') long = word(said);
            if (kind === 'x')
                for (let i = 0; i < said.length; ) {
                    const gap = said.indexOf(32, i);
                    const total = gap < 0 ? 0 : Number(word(said.subarray(i, gap)));
                    if (!Number.isInteger(total) || total < 5 || i + total > said.length) break;
                    const line = asText(said.subarray(gap + 1, i + total - 1)) ?? '';
                    if (line.startsWith('path=')) long = line.slice(5);
                    if (line.startsWith('size=')) wide = Number(line.slice(5));
                    i += total;
                }
        } else {
            const front = word(head.subarray(345, 500));
            const path = long ?? (front && word(head.subarray(257, 263)).startsWith('ustar') ? `${front}/` : '') + word(head.subarray(0, 100));
            const folder = kind === '5' || path.endsWith('/');
            const file = kind === '0' || kind === '\0' || kind === '7';
            entries.push({
                path: path.replace(/^\.\//, '').replace(/\/$/, '') || '.',
                folder,
                size: folder ? 0 : size,
                modified: number(head.subarray(136, 148)) || null,
                closed: folder || file ? undefined : 'link',
                take: async (most) => (size > most ? stop('too_big') : source.read(start, size)),
            });
            long = wide = null;
            if (entries.length > ENTRIES) stop('too_many');
        }
        at = start + Math.ceil(size / 512) * 512;
        if (performance.now() > until) stop('too_many');
    }
    return entries.filter((one) => one.path !== '.');
}
