/** Every file that is opened here is written by a stranger. So each reader has a limit for size, number and depth, and ends with one of these words. */
export type Reason = 'broken' | 'too_big' | 'too_many' | 'too_deep' | 'bomb' | 'crypted' | 'method' | 'other_kind' | 'pieces' | 'changed';
export class Trouble extends Error {
    reason: Reason;
    constructor(reason: Reason) {
        super(reason);
        this.reason = reason;
    }
}
export const stop = (reason: Reason): never => {
    throw new Trouble(reason);
};

/** Where bytes come from: a file that is here as a whole, or one that lies on the node and is read piece by piece. */
export interface Source {
    size: number;
    /** Exactly these bytes. Fewer mean that the file is shorter than it says, which is `broken`. */
    read(from: number, length: number): Promise<Uint8Array>;
    /** Reading a piece costs a question to the node. */
    far: boolean;
}
export const inHand = (bytes: Uint8Array): Source => ({
    size: bytes.length,
    far: false,
    read: async (from, length) => {
        if (from < 0 || length < 0 || from + length > bytes.length) stop('broken');
        return bytes.subarray(from, from + length);
    },
});

export const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Unpacks and stops as soon as there is more than `most`, whatever the file says about itself. */
export async function inflate(bytes: Uint8Array, kind: 'gzip' | 'deflate' | 'deflate-raw', most: number): Promise<Uint8Array> {
    const pieces: Uint8Array[] = [];
    let size = 0;
    const reader = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream(kind)).getReader();
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.length;
            if (size > most) stop('bomb');
            pieces.push(value);
        }
    } catch (error) {
        void reader.cancel().catch(() => {});
        if (error instanceof Trouble) throw error;
        stop('broken');
    }
    return together(pieces, size);
}
export async function deflate(bytes: Uint8Array, kind: 'gzip' | 'deflate'): Promise<Uint8Array> {
    return new Uint8Array(await new Response(new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream(kind))).arrayBuffer());
}
export function together(pieces: Uint8Array[], size = pieces.reduce((sum, one) => sum + one.length, 0)): Uint8Array {
    if (pieces.length === 1) return pieces[0];
    const all = new Uint8Array(size);
    let at = 0;
    for (const piece of pieces) {
        all.set(piece, at);
        at += piece.length;
    }
    return all;
}

let table: Uint32Array | null = null;
export function crc32(bytes: Uint8Array): number {
    table ??= Uint32Array.from({ length: 256 }, (_, n) => {
        for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
        return n >>> 0;
    });
    let sum = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) sum = table[(sum ^ bytes[i]) & 255] ^ (sum >>> 8);
    return (sum ^ 0xffffffff) >>> 0;
}

/** Text, or not: no zero byte, and nothing that is no UTF-8 but for the cut at the end. */
export function asText(bytes: Uint8Array, cut = false): string | null {
    if (bytes.includes(0)) return null;
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: cut });
    } catch {
        return null;
    }
}
const starts = (bytes: Uint8Array, ...want: number[]) => want.every((one, i) => bytes[i] === one);
const says = (bytes: Uint8Array, at: number, word: string) => [...word].every((sign, i) => bytes[at + i] === sign.charCodeAt(0));

/** What a file is by its first bytes. Its name may say anything. */
export function sniff(head: Uint8Array): 'sqlite' | 'zip' | 'gzip' | 'zlib' | 'pdf' | 'tar' | 'picture' | null {
    if (says(head, 0, 'SQLite format 3\0')) return 'sqlite';
    if (starts(head, 0x50, 0x4b, 3, 4) || starts(head, 0x50, 0x4b, 5, 6)) return 'zip';
    if (starts(head, 0x1f, 0x8b)) return 'gzip';
    if (says(head, 0, '%PDF-')) return 'pdf';
    if (says(head, 257, 'ustar')) return 'tar';
    if (starts(head, 0x89, 0x50, 0x4e, 0x47) || starts(head, 0xff, 0xd8, 0xff) || says(head, 0, 'GIF8') || (says(head, 0, 'RIFF') && says(head, 8, 'WEBP'))) return 'picture';
    if (head[0] === 0x78 && ((head[0] << 8) | head[1]) % 31 === 0) return 'zlib';
    return null;
}
