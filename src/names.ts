export interface Way {
    find: string;
    replace: string;
    /** `find` is a regular expression; $1 in `replace` is its first group. */
    pattern: boolean;
    before: string;
    after: string;
    letters: 'keep' | 'small' | 'large';
    /** Numbers behind the name, from here on. */
    number: number | null;
}
export type Wrong = 'empty' | 'sign' | 'long' | 'taken' | 'twice';
export interface Change {
    from: string;
    to: string;
    wrong?: Wrong;
}

/** The name and its ending. `.env` has none, `a.tar.gz` keeps both. */
export function split(name: string): [string, string] {
    const end = /(?<=.)(\.tar)?\.[^.\s]{1,12}$/i.exec(name);
    return end ? [name.slice(0, end.index), end[0]] : [name, ''];
}

/** New names for all of them, with what is wrong about each. Throws when the pattern cannot be read. */
export function plan(names: readonly string[], way: Way, there: ReadonlySet<string>): Change[] {
    const matcher = way.find ? new RegExp(way.pattern ? way.find : way.find.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'), 'gu') : null;
    const wide = way.number === null ? 0 : String(way.number + names.length - 1).length;
    const changes = names.map((from, i): Change => {
        const [name, end] = split(from);
        // Without a pattern $1 is just $1.
        let next = matcher ? name.replace(matcher, way.pattern ? way.replace : way.replace.replaceAll('$', '$$$$')) : name;
        if (way.letters !== 'keep') next = way.letters === 'small' ? next.toLowerCase() : next.toUpperCase();
        next = way.before + next + way.after;
        if (way.number !== null) next += String(way.number + i).padStart(wide, '0');
        return { from, to: (next + end).trim() };
    });
    const wanted = new Map<string, number>();
    changes.forEach(({ to }) => wanted.set(to, (wanted.get(to) ?? 0) + 1));
    return changes.map((change) => {
        const { from, to } = change;
        const wrong: Wrong | undefined =
            !to || to === '.' || to === '..' || !split(to)[0] ? 'empty'
            : /[/\0-\x1f]/.test(to) ? 'sign'
            : new TextEncoder().encode(to).length > 255 ? 'long'
            : (wanted.get(to) ?? 0) > 1 ? 'twice'
            : to !== from && there.has(to) ? 'taken'
            : undefined;
        return wrong ? { ...change, wrong } : change;
    });
}
