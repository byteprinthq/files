import { http } from '@pterodactyl/sdk';
import { address, why } from './api';

export interface Question {
    text: string;
    look_in: 'names' | 'text' | 'both';
    folder: string;
    only: string[];
    same_case: boolean;
    whole_words: boolean;
    pattern: boolean;
}
interface Line {
    line: number;
    text: string;
    from: number;
    to: number;
}
export interface Found {
    path: string;
    folder: boolean;
    /** The name itself fits, not only something inside. */
    named: boolean;
    size: number | null;
    lines: Line[];
}
export interface End {
    hits: number;
    files: number;
    left_out: number;
    early: 'hits' | 'time' | 'folders' | null;
}
export interface Result {
    running: boolean;
    files: Found[];
    end: End | null;
    problem: string | null;
}
type Message = Partial<Line> & { path?: string; folder?: boolean; size?: number; end?: End; problem?: string; detail?: string };

/** Asks the panel and hands on what is there so far, at most ten times a second. */
export async function look(uuid: string, question: Question, signal: AbortSignal, show: (result: Result) => void): Promise<void> {
    const files = new Map<string, Found>();
    let end: End | null = null;
    let problem: string | null = null;
    let read = 0;
    let shown = 0;
    let later: ReturnType<typeof setTimeout> | undefined;
    const take = (all: string, whole: boolean) => {
        const until = whole ? all.length : all.lastIndexOf('\n') + 1;
        if (until <= read) return;
        for (const text of all.slice(read, until).split('\n')) {
            if (!text) continue;
            let hit: Message;
            try {
                hit = JSON.parse(text) as Message;
            } catch {
                continue;
            }
            if (hit.end) end = hit.end;
            else if (hit.problem) problem = hit.detail ? `${hit.problem} ${hit.detail}` : hit.problem;
            else if (hit.path) {
                const file = files.get(hit.path) ?? { path: hit.path, folder: false, named: false, size: null, lines: [] };
                if (hit.line === undefined) Object.assign(file, { folder: hit.folder, named: true, size: hit.size ?? null });
                else file.lines.push({ line: hit.line, text: hit.text ?? '', from: hit.from ?? 0, to: hit.to ?? 0 });
                files.set(hit.path, file);
            }
        }
        read = until;
    };
    const say = (running: boolean) => !signal.aborted && show({ running, files: [...files.values()], end, problem });
    try {
        const { data } = await http.post<string>(`${address(uuid)}/search`, question, {
            signal,
            timeout: 70_000,
            responseType: 'text',
            // Lines of JSON, not one JSON.
            transformResponse: (text: string) => text,
            onDownloadProgress: ({ event }) => {
                const request = (event as ProgressEvent | undefined)?.target as XMLHttpRequest | undefined;
                if (!request || request.status !== 200) return;
                const now = () => {
                    shown = performance.now();
                    take(request.responseText, false);
                    say(true);
                };
                clearTimeout(later);
                // Not more than ten times a second, but the last ones are never held back until the next come.
                if (performance.now() - shown >= 100) now();
                else later = setTimeout(now, 100);
            },
        });
        take(data, true);
        if (!end && !problem) end = { hits: 0, files: 0, left_out: 0, early: 'time' };
    } catch (error) {
        clearTimeout(later);
        if (signal.aborted) return;
        // The refusal arrives as text, too.
        const response = (error as { response?: { data?: unknown } }).response;
        if (typeof response?.data === 'string') {
            try {
                response.data = JSON.parse(response.data);
            } catch {
                // Then the sentence of the panel for this kind of refusal.
            }
        }
        problem = why(error);
    }
    clearTimeout(later);
    say(false);
}
