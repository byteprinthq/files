import { http, invalidateServerData, queryClient } from '@pterodactyl/sdk';
import { useSyncExternalStore } from 'react';
import { address, why } from '../api';
import { sumOf } from './sum';

/** An upload as the panel knows it. */
export interface Known {
    id: string;
    path: string;
    size: number;
    piece: number;
    state: 'open' | 'joining' | 'failed' | 'done';
    problem: string | null;
    at: string;
    arrived: number;
    /** What really lies there: number of the piece and its sum. */
    there?: Record<string, string>;
    done?: number;
}
export interface Sending {
    key: number;
    uuid: string;
    folder: string;
    file: File;
    /** `ask`: the name is taken. `wait`: the line is broken, it goes on by itself. */
    state: 'next' | 'check' | 'send' | 'wait' | 'pause' | 'join' | 'ask' | 'done' | 'failed';
    sent: number;
    problem: string | null;
    replace: boolean;
    id?: string;
    stop?: AbortController;
}

let all: readonly Sending[] = [];
let keys = 0;
const listeners = new Set<() => void>();
const set = (key: number, to: Partial<Sending>) => {
    all = all.map((one) => (one.key === key ? { ...one, ...to } : one));
    listeners.forEach((listener) => listener());
};
const get = (key: number) => all.find((one) => one.key === key);
const listen = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
};
export const useSendings = () => useSyncExternalStore(listen, () => all);
const runs = new Set<Sending['state']>(['check', 'send', 'wait']);
export const isRunning = (one: Sending) => runs.has(one.state) || one.state === 'join';

// The joining goes on without us, and what has arrived stays. So only what is still being sent is worth a question.
const guard = (event: BeforeUnloadEvent) => {
    if (all.some((one) => runs.has(one.state))) event.preventDefault();
};

class Final extends Error {}
class Paused extends Error {}
interface Answer {
    response?: { status?: number; data?: { message?: unknown; there?: boolean; missing?: number[] } };
}
const answerOf = (error: unknown) => (error as Answer | null)?.response;
/** What another try can mend: no answer at all, a busy or broken other side. */
const passes = (error: unknown) => {
    const status = answerOf(error)?.status;
    return !(error instanceof Final) && !(error instanceof Paused) && (!status || status === 408 || status === 429 || status >= 500);
};

const rest = (time: number, signal: AbortSignal) =>
    new Promise<void>((done, fail) => {
        const stop = () => {
            clearTimeout(timer);
            window.removeEventListener('online', end);
            fail(new Paused());
        };
        const end = () => {
            clearTimeout(timer);
            window.removeEventListener('online', end);
            signal.removeEventListener('abort', stop);
            done();
        };
        const timer = setTimeout(end, time);
        window.addEventListener('online', end, { once: true });
        if (signal.aborted) stop();
        else signal.addEventListener('abort', stop, { once: true });
    });

/** Tries again for about an hour, less and less often, and at once when the computer is back on the net. */
async function again<T>(key: number, signal: AbortSignal, act: () => Promise<T>): Promise<T> {
    for (let n = 0; ; n++) {
        if (signal.aborted) throw new Paused();
        try {
            const got = await act();
            if (get(key)?.state === 'wait') set(key, { state: 'send' });
            return got;
        } catch (error) {
            if (signal.aborted) throw new Paused();
            if (!passes(error) || n >= 120) throw error;
            if (n > 0) set(key, { state: 'wait' });
            await rest(Math.min(30_000, 1000 * 2 ** n), signal);
        }
    }
}

/** One piece to the node. The old way of asking, because the new one does not say how far it is. */
const put = (url: string, name: string, part: Blob, signal: AbortSignal, onStep: (sent: number) => void) =>
    new Promise<void>((done, fail) => {
        const form = new FormData();
        form.append('files', part, name);
        const line = new XMLHttpRequest();
        let quiet: ReturnType<typeof setTimeout>;
        const stop = () => line.abort();
        const end = (error?: unknown) => {
            clearTimeout(quiet);
            signal.removeEventListener('abort', stop);
            if (error) fail(error);
            else done();
        };
        // A line that is dead but not closed says nothing for ever.
        const alive = () => {
            clearTimeout(quiet);
            quiet = setTimeout(stop, 60_000);
        };
        line.upload.onprogress = (event) => {
            alive();
            onStep(Math.min(part.size, event.loaded));
        };
        line.onerror = () => end(new Error('line'));
        line.onabort = () => end(new Error('stopped'));
        line.onload = () => {
            if (line.status >= 200 && line.status < 300) return end();
            let said: unknown = null;
            try {
                said = (JSON.parse(line.responseText) as { error?: unknown }).error;
            } catch {}
            // An address that ran out is asked for anew with the next try.
            const status = line.status === 401 || line.status === 403 ? 503 : line.status;
            end({ response: { status, data: { message: typeof said === 'string' ? said : undefined } } });
        };
        signal.addEventListener('abort', stop, { once: true });
        alive();
        line.open('POST', url);
        line.send(form);
    });

const nameOf = (number: number) => String(number).padStart(5, '0');
const AT_ONCE = 2;

async function run(key: number) {
    const one = get(key);
    if (!one) return;
    const { uuid, file, folder } = one;
    const stop = new AbortController();
    const { signal } = stop;
    set(key, { state: 'check', problem: null, stop });
    const base = `${address(uuid)}/large`;
    const part = (known: Known, number: number) => file.slice(number * known.piece, Math.min(file.size, (number + 1) * known.piece));
    try {
        const begin = () => http.post<Known>(base, { folder, name: file.name, size: file.size, modified: Math.floor(file.lastModified / 1000), replace: get(key)?.replace ?? false }, { signal }).then(({ data }) => data);
        let known = await again(key, signal, begin);
        set(key, { id: known.id });
        // The same name, size and time, but is it the same file? The first and the last piece say so.
        const told = Object.keys(known.there ?? {}).map(Number);
        for (const number of new Set([told[0], told.at(-1)])) {
            if (number === undefined) continue;
            if ((await sumOf(part(known, number))) === known.there?.[number]) continue;
            await again(key, signal, () => http.delete(`${base}/${known.id}`, { signal }));
            known = await again(key, signal, begin);
            set(key, { id: known.id });
            break;
        }
        const count = Math.max(1, Math.ceil(file.size / known.piece));
        let missing = known.state === 'joining' ? [] : Array.from({ length: count }, (_, number) => number).filter((number) => !known.there?.[number]);
        for (let round = 0; known.state !== 'joining'; round++) {
            const now = new Map<number, number>();
            let arrived = file.size - missing.reduce((size, number) => size + part(known, number).size, 0);
            let shown = 0;
            const step = (sure = false) => {
                if (!sure && Date.now() - shown < 200) return;
                shown = Date.now();
                set(key, { sent: arrived + [...now.values()].reduce((a, b) => a + b, 0) });
            };
            set(key, { state: 'send' });
            step(true);
            const queue = missing.slice();
            const work = async () => {
                let before: { arrived: number; sum: string } | null = null;
                for (;;) {
                    if (signal.aborted) throw new Paused();
                    const number = queue.shift();
                    if (number === undefined && !before) return;
                    const last: { arrived: number; sum: string } | null = before;
                    let url: string | null = await again(key, signal, async () => (await http.post<{ url: string | null }>(`${base}/${known.id}/next`, { ...last, want: number }, { signal })).data.url);
                    before = null;
                    if (number === undefined) return;
                    const bytes = part(known, number);
                    const sum = sumOf(bytes).catch(() => {
                        throw new Final('gone');
                    });
                    sum.catch(() => {});
                    await again(key, signal, async () => {
                        // Each address is good for one question.
                        const to = url ?? (await http.post<{ url: string }>(`${base}/${known.id}/next`, { want: number }, { signal })).data.url;
                        url = null;
                        now.set(number, 0);
                        await put(to, nameOf(number), bytes, signal, (sent) => {
                            now.set(number, sent);
                            step();
                        });
                    });
                    before = { arrived: number, sum: await sum };
                    now.delete(number);
                    arrived += bytes.size;
                    step(true);
                }
            };
            const workers = Array.from({ length: Math.min(AT_ONCE, queue.length) }, work);
            try {
                await Promise.all(workers);
            } catch (error) {
                stop.abort();
                await Promise.allSettled(workers);
                throw error;
            }
            const left = await again(key, signal, async () => {
                try {
                    await http.post(`${base}/${known.id}/end`, undefined, { signal, timeout: 60_000 });
                    return [];
                } catch (error) {
                    const missed = answerOf(error)?.data?.missing;
                    if (missed) return missed;
                    // It has begun already, and only the answer got lost.
                    if ([404, 409].includes(answerOf(error)?.status ?? 0)) return [];
                    throw error;
                }
            });
            if (!left.length) break;
            if (round >= 3) throw new Final('lost');
            missing = left;
        }
        set(key, { state: 'join', sent: 0 });
        for (;;) {
            await rest(1000, signal);
            const { data } = await again(key, signal, () => http.post<Known>(`${base}/${known.id}/look`, undefined, { signal }));
            if (data.state === 'done') break;
            if (data.state !== 'joining') throw { response: { status: 422, data: { message: data.problem } } };
            set(key, { state: 'join', sent: data.done ?? 0 });
        }
        set(key, { state: 'done', sent: file.size });
        void invalidateServerData(uuid, ['files', 'resources']);
    } catch (error) {
        if (error instanceof Paused || (signal.aborted && get(key)?.state === 'pause')) set(key, { state: 'pause' });
        else if (answerOf(error)?.data?.there && answerOf(error)?.status === 409) set(key, { state: 'ask' });
        else set(key, { state: 'failed', problem: error instanceof Final ? error.message : why(error) });
    } finally {
        void queryClient.invalidateQueries({ queryKey: ['files', uuid, 'large'] });
        go();
    }
}

/** One file after the other: two at once would only share the line. */
function go() {
    if (all.some((one) => runs.has(one.state))) return;
    const next = all.find((one) => one.state === 'next');
    if (next) void run(next.key);
    else window.removeEventListener('beforeunload', guard);
}

export function send(uuid: string, folder: string, files: readonly File[]) {
    const known = (file: File) => all.some((one) => one.uuid === uuid && one.folder === folder && one.file.name === file.name && one.state !== 'done' && one.state !== 'failed');
    const added = files.filter((file) => !known(file)).map((file): Sending => ({ key: ++keys, uuid, folder, file, state: 'next', sent: 0, problem: null, replace: false }));
    // What has come to an end for the same place makes room for the new one.
    all = [...all.filter((one) => !added.some((two) => one.uuid === uuid && one.folder === two.folder && one.file.name === two.file.name)), ...added];
    listeners.forEach((listener) => listener());
    window.addEventListener('beforeunload', guard);
    go();
}
export function goOn(key: number, replace?: boolean) {
    set(key, { state: 'next', ...(replace === undefined ? {} : { replace }) });
    window.addEventListener('beforeunload', guard);
    go();
}
export function pause(key: number) {
    const one = get(key);
    set(key, { state: 'pause' });
    one?.stop?.abort();
}
/** Off the list, and what has arrived is removed from the server. */
export async function drop(key: number) {
    const one = get(key);
    if (!one) return;
    pause(key);
    if (one.id && one.state !== 'done') await http.delete(`${address(one.uuid)}/large/${one.id}`).catch((error) => {
        if (answerOf(error)?.status !== 404) throw error;
    });
    all = all.filter((other) => other.key !== key);
    listeners.forEach((listener) => listener());
    void queryClient.invalidateQueries({ queryKey: ['files', one.uuid, 'large'] });
    go();
}
