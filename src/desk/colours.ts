/** The colours of one line in the second editor: remarks, names, texts, numbers and words such as true. One look at one line, nothing more. */
export type Piece = [text: string, kind: 'remark' | 'name' | 'text' | 'number' | 'word' | null];

const remarks: [RegExp, RegExp][] = [
    [/\.(ya?ml|properties|toml|conf|cfg|env|sh|bash|py|rb|sk|pteroignore|gitignore)$/i, /^\s*#|\s#/],
    [/\.(ini|cnf|vdf|acf)$/i, /^\s*[;#]/],
    [/\.(lua|sql)$/i, /--/],
    [/\.(jsonc?|json5|js|mjs|cjs|ts|cs|java|kt|php|gradle|css)$/i, /(?<!:)\/\//],
];
const token = /("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?)|(?<![\w.])(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)(?![\w.])|\b(true|false|null|yes|no|on|off|nil|none)\b/gi;

export function colour(line: string, name: string): Piece[] {
    // A line like this is data somebody packed into one, and colours would help nobody.
    if (line.length > 2000) return [[line, null]];
    const pieces: Piece[] = [];
    const sign = remarks.find(([end]) => end.test(name))?.[1];
    const cut = sign ? line.search(sign) : -1;
    // A # inside a text is no remark.
    const quoted = cut > 0 && ((line.slice(0, cut).match(/"/g)?.length ?? 0) % 2 === 1 || (line.slice(0, cut).match(/'/g)?.length ?? 0) % 2 === 1);
    const body = cut >= 0 && !quoted ? line.slice(0, cut) : line;
    const key = /^(\s*(?:- )?)("[^"]*"|'[^']*'|[\w.$/ -]+?)(\s*[:=])(?=\s|$|[^\s:/])/.exec(body);
    let at = 0;
    if (key) {
        if (key[1]) pieces.push([key[1], null]);
        pieces.push([key[2], 'name'], [key[3], null]);
        at = key[0].length;
    }
    const rest = body.slice(at);
    let last = 0;
    for (const hit of rest.matchAll(token)) {
        if (hit.index > last) pieces.push([rest.slice(last, hit.index), null]);
        pieces.push([hit[0], hit[1] ? 'text' : hit[2] ? 'number' : 'word']);
        last = hit.index + hit[0].length;
    }
    if (last < rest.length) pieces.push([rest.slice(last), null]);
    if (body.length < line.length) pieces.push([line.slice(body.length), 'remark']);
    return pieces;
}
