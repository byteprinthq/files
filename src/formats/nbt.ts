import { deflate, inflate, sniff, stop, together, Trouble, view } from './bytes.ts';

/**
 * NBT, the way Minecraft keeps its data. The file is read into a tree, and a change is put into the bytes at its own place: everything
 * else stays byte for byte as it was, also what we do not know about.
 */
export type Kind = 'byte' | 'short' | 'int' | 'long' | 'float' | 'double' | 'bytes' | 'text' | 'list' | 'compound' | 'ints' | 'longs';
const kinds: (Kind | null)[] = [null, 'byte', 'short', 'int', 'long', 'float', 'double', 'bytes', 'text', 'list', 'compound', 'ints', 'longs'];
const widths: Partial<Record<Kind, number>> = { byte: 1, short: 2, int: 4, long: 8, float: 4, double: 8 };

export interface Tag {
    kind: Kind;
    /** The name in a compound; null in a list. */
    name: string | null;
    /** Where its value begins and ends in the unpacked bytes. */
    from: number;
    to: number;
    /** What is in a compound or a list. */
    tags?: Tag[];
    /** How many numbers are in an array. */
    count?: number;
}
export interface Nbt {
    bytes: Uint8Array;
    root: Tag;
    pack: 'gzip' | 'deflate' | null;
    /** Bedrock writes numbers the other way round, and puts eight bytes in front of level.dat. */
    little: boolean;
    head: number;
}
const DEPTH = 512;
const TAGS = 1_500_000;
export const UNPACKED = 256 * 1024 * 1024;

export async function openNbt(file: Uint8Array): Promise<Nbt> {
    const kind = sniff(file.subarray(0, 512));
    const pack = kind === 'gzip' ? 'gzip' : kind === 'zlib' ? 'deflate' : null;
    if (kind && !pack) stop('other_kind');
    const bytes = pack ? await inflate(file, pack, UNPACKED) : file;
    let first: unknown;
    // The usual way first, then Bedrock's, then Bedrock's with its head.
    for (const [little, head] of [
        [false, 0],
        [true, 0],
        [true, 8],
    ] as const) {
        if (head && (bytes.length < 8 || view(bytes).getUint32(4, true) !== bytes.length - 8)) continue;
        try {
            return { bytes, root: read(bytes, little, head), pack, little, head };
        } catch (error) {
            if (error instanceof Trouble && error.reason !== 'broken') throw error;
            first ??= error;
        }
    }
    throw first;
}

function read(bytes: Uint8Array, little: boolean, head: number): Tag {
    const data = view(bytes);
    let at = head;
    let tags = 0;
    const need = (length: number) => {
        if (length < 0 || at + length > bytes.length) stop('broken');
        at += length;
        return at - length;
    };
    const kindAt = () => kinds[bytes[need(1)]];
    const text = () => {
        const length = data.getUint16(need(2), little);
        const from = need(length);
        return readText(bytes.subarray(from, from + length));
    };
    const length = () => data.getInt32(need(4), little);
    const value = (kind: Kind, name: string | null, depth: number): Tag => {
        if (++tags > TAGS) stop('too_many');
        if (depth > DEPTH) stop('too_deep');
        const from = at;
        const width = widths[kind];
        const tag: Tag = { kind, name, from, to: 0 };
        if (width) need(width);
        else if (kind === 'text') need(data.getUint16(need(2), little));
        else if (kind === 'bytes' || kind === 'ints' || kind === 'longs') {
            tag.count = length();
            if (tag.count < 0) stop('broken');
            need(tag.count * (kind === 'bytes' ? 1 : kind === 'ints' ? 4 : 8));
        } else if (kind === 'list') {
            const inner = bytes[need(1)];
            const count = length();
            const of = kinds[inner];
            tag.tags = [];
            // A list of nothing may be as long as it likes; the game takes it for an empty one.
            if (count > 0 && (inner > 12 || !of)) stop('broken');
            // Before anything is made: so many cannot be in what is left.
            if (count > bytes.length - at) stop('broken');
            for (let i = 0; i < count && of; i++) tag.tags.push(value(of, null, depth + 1));
        } else {
            tag.tags = [];
            for (;;) {
                const id = bytes[need(1)];
                if (id === 0) break;
                const of = kinds[id];
                if (!of) stop('broken');
                tag.tags.push(value(of as Kind, text(), depth + 1));
            }
        }
        tag.to = at;
        return tag;
    };
    const kind = kindAt();
    if (kind !== 'compound' && kind !== 'list') stop('broken');
    // Since 1.20.2 the game sends a root without a name, and some programs keep it like that in files, too.
    const before = at;
    try {
        const root = value(kind as Kind, text(), 0);
        if (rest(bytes, at)) return root;
    } catch (error) {
        if (error instanceof Trouble && error.reason !== 'broken') throw error;
    }
    at = before;
    tags = 0;
    const root = value(kind as Kind, null, 0);
    return rest(bytes, at) ? root : stop('broken');
}
/** After the end there may be zeros, nothing else. */
const rest = (bytes: Uint8Array, at: number) => bytes.length - at < 4096 && bytes.subarray(at).every((one) => one === 0);

/** Java's own kind of UTF-8: zero as two bytes, a smiley as two times three. */
export function readText(bytes: Uint8Array): string {
    let said = '';
    for (let i = 0; i < bytes.length; ) {
        const a = bytes[i];
        if (a < 0x80) {
            said += String.fromCharCode(a);
            i++;
        } else if (a >> 5 === 6 && i + 1 < bytes.length) {
            said += String.fromCharCode(((a & 31) << 6) | (bytes[i + 1] & 63));
            i += 2;
        } else if (a >> 4 === 14 && i + 2 < bytes.length) {
            said += String.fromCharCode(((a & 15) << 12) | ((bytes[i + 1] & 63) << 6) | (bytes[i + 2] & 63));
            i += 3;
        } else if (a >> 3 === 30 && i + 3 < bytes.length) {
            // Bedrock writes the usual UTF-8.
            said += String.fromCodePoint(Math.min(0x10ffff, ((a & 7) << 18) | ((bytes[i + 1] & 63) << 12) | ((bytes[i + 2] & 63) << 6) | (bytes[i + 3] & 63)));
            i += 4;
        } else {
            said += '\ufffd';
            i++;
        }
    }
    return said;
}
export function writeText(text: string, little = false): Uint8Array {
    if (little) return new TextEncoder().encode(text);
    const out: number[] = [];
    for (let i = 0; i < text.length; i++) {
        const sign = text.charCodeAt(i);
        if (sign > 0 && sign < 0x80) out.push(sign);
        else if (sign < 0x800) out.push(0xc0 | (sign >> 6), 0x80 | (sign & 63));
        else out.push(0xe0 | (sign >> 12), 0x80 | ((sign >> 6) & 63), 0x80 | (sign & 63));
    }
    return Uint8Array.from(out);
}

/** A number or a text as it is shown and typed. A long is never put through a number of JavaScript, which would round it. */
export function valueOf({ bytes, little }: Nbt, tag: Tag): string {
    const data = view(bytes);
    switch (tag.kind) {
        case 'byte':
            return String(data.getInt8(tag.from));
        case 'short':
            return String(data.getInt16(tag.from, little));
        case 'int':
            return String(data.getInt32(tag.from, little));
        case 'long':
            return String(data.getBigInt64(tag.from, little));
        case 'float':
            return shortest(data.getFloat32(tag.from, little));
        case 'double':
            return String(data.getFloat64(tag.from, little));
        case 'text':
            return readText(bytes.subarray(tag.from + 2, tag.to));
        default:
            return '';
    }
}
/** 0.1 and not 0.10000000149011612: the fewest digits that give the same number again. */
function shortest(value: number): string {
    for (let digits = 6; digits < 9; digits++) {
        const said = Number(value.toPrecision(digits));
        if (Math.fround(said) === value) return String(said);
    }
    return String(value);
}

/** The first numbers of an array, for showing. */
export function numbersOf({ bytes, little }: Nbt, tag: Tag, most: number): string[] {
    const data = view(bytes);
    const count = Math.min(tag.count ?? 0, most);
    return Array.from({ length: count }, (_, i) => String(tag.kind === 'bytes' ? data.getInt8(tag.from + 4 + i) : tag.kind === 'ints' ? data.getInt32(tag.from + 4 + i * 4, little) : data.getBigInt64(tag.from + 4 + i * 8, little)));
}

const whole: Partial<Record<Kind, bigint>> = { byte: 7n, short: 15n, int: 31n, long: 63n };
/** What was typed as the bytes of this kind, or null when it does not fit there. */
export function bytesFor(kind: Kind, typed: string, little: boolean): Uint8Array | null {
    if (kind === 'text') {
        const text = writeText(typed, little);
        if (text.length > 0xffff) return null;
        const all = new Uint8Array(text.length + 2);
        view(all).setUint16(0, text.length, little);
        all.set(text, 2);
        return all;
    }
    const said = typed.trim();
    const out = new Uint8Array(widths[kind] ?? 0);
    const data = view(out);
    const bits = whole[kind];
    if (bits !== undefined) {
        if (!/^[+-]?\d{1,20}$/.test(said)) return null;
        const number = BigInt(said.replace(/^\+/, ''));
        if (number >= 1n << bits || number < -(1n << bits)) return null;
        if (kind === 'byte') data.setInt8(0, Number(number));
        else if (kind === 'short') data.setInt16(0, Number(number), little);
        else if (kind === 'int') data.setInt32(0, Number(number), little);
        else data.setBigInt64(0, number, little);
        return out;
    }
    if (kind !== 'float' && kind !== 'double') return null;
    const special: Record<string, number> = { NaN: Number.NaN, Infinity: Number.POSITIVE_INFINITY, '-Infinity': Number.NEGATIVE_INFINITY };
    if (!(said in special) && !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(said)) return null;
    const number = special[said] ?? Number(said);
    // Written out it would be an endless number.
    if (!(said in special) && !Number.isFinite(kind === 'float' ? Math.fround(number) : number)) return null;
    if (kind === 'float') data.setFloat32(0, number, little);
    else data.setFloat64(0, number, little);
    return out;
}

/** The file with one value changed, read anew. */
export function change(nbt: Nbt, tag: Tag, typed: string): Nbt | null {
    const fresh = bytesFor(tag.kind, typed, nbt.little);
    if (!fresh) return null;
    const bytes = together([nbt.bytes.slice(0, tag.from), fresh, nbt.bytes.slice(tag.to)]);
    if (nbt.head) view(bytes).setUint32(4, bytes.length - nbt.head, true);
    return { ...nbt, bytes, root: read(bytes, nbt.little, nbt.head) };
}
/** Packed the same way it came. */
export const writeNbt = (nbt: Nbt): Promise<Uint8Array> => (nbt.pack ? deflate(nbt.bytes, nbt.pack) : Promise.resolve(nbt.bytes));
