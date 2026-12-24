/** Looks for mistakes that keep a program from reading a file. The key names a sentence in the seven languages. */
export interface Mistake {
    line: number;
    key: string;
    values?: Record<string, string | number>;
}
export type Kind = 'json' | 'yaml' | 'properties';

export function kindOf(name: string): Kind | null {
    if (/\.(json|mcmeta)$/i.test(name)) return 'json';
    if (/\.ya?ml$/i.test(name)) return 'yaml';
    return /\.properties$/i.test(name) ? 'properties' : null;
}

class Stop extends Error {
    readonly at: number;
    readonly key: string;
    readonly values?: Record<string, string | number>;
    constructor(at: number, key: string, values?: Record<string, string | number>) {
        super(key);
        this.at = at;
        this.key = key;
        this.values = values;
    }
}

/** JSON.parse says yes or no, but each browser names the place in its own words or not at all. */
export function checkJson(text: string): Mistake | null {
    const source = text.replace(/^\uFEFF/, '');
    if (!source.trim()) return null;
    try {
        JSON.parse(source);
        return null;
    } catch {
        // Looked for below.
    }
    let at = 0;
    const fail = (key: string, place = at, values?: Record<string, string | number>): never => {
        throw new Stop(place, key, values);
    };
    const space = () => {
        while (' \t\r\n'.includes(source[at] || 'x')) at++;
        if (source[at] === '/' && '/*'.includes(source[at + 1] || 'x')) fail('json_comment');
    };
    const string = () => {
        const start = at++;
        for (; source[at] !== '"'; at++) {
            if (at >= source.length || source[at] === '\n') fail('json_open_text', start);
            if (source[at] < ' ') fail('json_sign');
            if (source[at] === '\\') {
                at++;
                if (source[at] === 'u' ? !/^[0-9a-f]{4}$/i.test(source.slice(at + 1, at + 5)) : !'"\\/bfnrt'.includes(source[at] || 'x')) fail('json_backslash');
            }
        }
        at++;
    };
    // By hand instead of one function calling itself: a file of ten thousand brackets must not break the page.
    const open: { sign: string; at: number }[] = [];
    try {
        let state: 'value' | 'first' | 'key' | 'after' = 'value';
        for (;;) {
            space();
            const sign = source[at];
            const inside = open.at(-1);
            if (sign === undefined) {
                if (inside) fail('json_open', inside.at, { sign: inside.sign });
                fail('json_end', source.trimEnd().length);
            }
            if (state === 'after') {
                if (!inside) fail('json_more');
                const close = inside!.sign === '{' ? '}' : ']';
                if (sign === close) {
                    open.pop();
                    at++;
                    if (!open.length) {
                        space();
                        if (at < source.length) fail('json_more');
                        return null;
                    }
                } else if (sign === ',') {
                    at++;
                    space();
                    if (source[at] === '}' || source[at] === ']') fail('json_last_comma', at - 1);
                    state = inside!.sign === '{' ? 'key' : 'value';
                } else if (sign === '}' || sign === ']') {
                    fail('json_wrong_close', at, { sign, wanted: close });
                } else {
                    // The comma is missing where the thing before it ends.
                    fail('json_comma', source.slice(0, at).trimEnd().length - 1);
                }
                continue;
            }
            if (state === 'first' && sign === (inside!.sign === '{' ? '}' : ']')) {
                state = 'after';
                continue;
            }
            if (state === 'key' || (state === 'first' && inside!.sign === '{')) {
                if (sign !== '"') fail(sign === "'" ? 'json_quotes' : 'json_key');
                string();
                space();
                if (source[at] !== ':') fail('json_colon');
                at++;
                state = 'value';
                continue;
            }
            if (sign === '{' || sign === '[') {
                open.push({ sign, at });
                at++;
                state = 'first';
                continue;
            }
            if (sign === '"') {
                string();
            } else {
                const word = /^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)(?![\w.+-])/.exec(source.slice(at, at + 400));
                if (!word) fail(sign === "'" ? 'json_quotes' : sign === '}' || sign === ']' || sign === ',' ? 'json_value' : 'json_word', at, sign === "'" ? undefined : { word: /^[^\s,}\]]{0,30}/.exec(source.slice(at, at + 40))![0] || sign });
                at += word![0].length;
            }
            state = 'after';
            if (!open.length) {
                space();
                if (at < source.length) fail('json_more');
                return null;
            }
        }
    } catch (problem) {
        if (!(problem instanceof Stop)) throw problem;
        return { line: source.slice(0, Math.max(0, problem.at)).split('\n').length, key: problem.key, values: problem.values };
    }
}

export function checkProperties(text: string): Mistake | null {
    const lines = text.split(/\r\n|\r|\n/);
    const seen = new Map<string, number>();
    for (let i = 0; i < lines.length; i++) {
        const first = i;
        let line = lines[i].replace(/^[ \t\f]+/, '');
        if (!line || line[0] === '#' || line[0] === '!') continue;
        // A backslash at the end carries on in the next line.
        while (/(^|[^\\])(\\\\)*\\$/.test(line) && i + 1 < lines.length) line = line.slice(0, -1) + lines[++i].replace(/^[ \t\f]+/, '');
        const wrong = /(?:^|[^\\])(?:\\\\)*\\u(?![0-9a-f]{4})/i.exec(line);
        if (wrong) return { line: first + 1, key: 'properties_unicode' };
        const key = /^((?:\\.|[^\\=: \t\f])*)([ \t\f]*[=:]|[ \t\f]|$)/.exec(line);
        const name = key?.[1] ?? '';
        if (!name) return { line: first + 1, key: 'properties_name' };
        if (!key?.[2]) return { line: first + 1, key: 'properties_sign', values: { name: name.slice(0, 60) } };
        const before = seen.get(name);
        if (before) return { line: first + 1, key: 'properties_twice', values: { name: name.slice(0, 60), line: before } };
        seen.set(name, first + 1);
    }
    return null;
}
