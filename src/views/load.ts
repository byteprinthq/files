import { http } from '@pterodactyl/sdk';
import { address } from '../api';
import { together, Trouble, type Reason } from '../formats/bytes.ts';
import type { FromReader, Questions, ToReader, What } from '../formats/talk.ts';
import Made from '../formats/worker.ts?worker&inline';

/** A file for our views: here as a whole, or too large for that and read piece by piece through the program on the node. */
export interface Opened {
    size: number;
    bytes: Uint8Array | null;
    /** Exactly these bytes of it. */
    read(from: number, length: number): Promise<Uint8Array>;
}
export type Wrong = Reason | 'gone' | 'no_way' | 'slow' | 'too_large';
export class Problem extends Error {
    reason: Wrong;
    /** For `too_large`: how much is allowed. */
    most: number;
    constructor(reason: Wrong, most = 0) {
        super(reason);
        this.reason = reason;
        this.most = most;
    }
}

const piece = async (uuid: string, path: string, from: number, length: number, signal?: AbortSignal) => {
    const { data } = await http.post<ArrayBuffer>(`${address(uuid)}/piece`, { file: path, from, length }, { responseType: 'arraybuffer', signal, timeout: 30_000 });
    return new Uint8Array(data);
};

/** Straight from the node to the browser: nothing of the file goes through the panel. */
export async function openFile(uuid: string, path: string, signal: AbortSignal, onStep?: (got: number, of: number) => void): Promise<Opened> {
    const { data } = await http.post<{ url: string; most: number; pieces: boolean }>(`${address(uuid)}/open`, { file: path }, { signal });
    const stop = new AbortController();
    const end = () => stop.abort();
    signal.addEventListener('abort', end, { once: true });
    try {
        const answer = await fetch(data.url, { signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer' }).catch((error: unknown) => {
            throw signal.aborted ? error : new Problem('no_way');
        });
        if (!answer.ok || !answer.body) throw new Problem('gone');
        const size = Number(answer.headers.get('Content-Length')) || 0;
        if (size > data.most) {
            stop.abort();
            if (!data.pieces) throw new Problem('too_large', data.most);
            return { size, bytes: null, read: (from, length) => piece(uuid, path, from, length, signal) };
        }
        const parts: Uint8Array[] = [];
        let got = 0;
        const reader = answer.body.getReader();
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            got += value.length;
            // A log can grow while it comes.
            if (got > data.most) {
                stop.abort();
                throw new Problem('too_large', data.most);
            }
            parts.push(value);
            onStep?.(got, size);
        }
        const bytes = together(parts, got);
        return { size: got, bytes, read: async (from, length) => bytes.subarray(from, from + length) };
    } finally {
        signal.removeEventListener('abort', end);
    }
}

/** The reader behind a page. A file that keeps it busy for too long loses it: then nothing hangs. */
let readers = 0;
export class Reader {
    /** To know its answers by. */
    readonly id = ++readers;
    private worker: Worker = new Made();
    private waiting = new Map<number, { resolve(answer: unknown): void; reject(error: Error): void; late: ReturnType<typeof setTimeout> }>();
    private next = 0;
    private far: boolean;

    constructor(file: Opened) {
        this.far = !file.bytes;
        this.worker.onmessage = ({ data }: MessageEvent<FromReader>) => {
            if ('piece' in data) {
                void file.read(data.from, data.length).then(
                    (bytes) => this.say({ piece: data.piece, bytes }),
                    () => this.say({ piece: data.piece, bytes: null })
                );
                return;
            }
            const one = this.waiting.get(data.id);
            if (!one) return;
            clearTimeout(one.late);
            this.waiting.delete(data.id);
            if ('reason' in data) one.reject(new Trouble(data.reason));
            else one.resolve(data.answer);
        };
        // Out of memory ends the worker, not the page.
        this.worker.onerror = () => this.end('too_big');
        this.say(file.bytes ? { bytes: file.bytes } : { far: file.size });
    }
    private say(message: ToReader) {
        this.worker.postMessage(message);
    }
    ask<Name extends What>(what: Name, ask: Questions[Name]['ask']): Promise<Questions[Name]['answer']> {
        const id = ++this.next;
        return new Promise((resolve, reject) => {
            const late = setTimeout(() => this.end('slow'), this.far ? 120_000 : 30_000);
            this.waiting.set(id, { resolve: resolve as (answer: unknown) => void, reject, late });
            this.say({ id, what, ask });
        });
    }
    end(reason: Wrong = 'slow') {
        this.worker.terminate();
        for (const one of this.waiting.values()) {
            clearTimeout(one.late);
            one.reject(new Problem(reason));
        }
        this.waiting.clear();
    }
}
