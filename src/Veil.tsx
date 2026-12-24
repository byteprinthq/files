import { http, toast, useCurrentServerRequired } from '@pterodactyl/sdk';
import { Fragment, useState, type ReactNode } from 'react';
import { address, why } from './api';
import { useWords } from './words';

/** Where a line comes from: a file as it is now, or an earlier version. */
export type Source = { file: string } | { version: number };
interface Seen {
    text: string;
    values: string[];
}

/** The panel sends a seal in place of a password or key. The letters in it are the same for the same value and say nothing else. */
const seal = /\uFFFC([0-9a-f]*)\uFFFC/;

/** A text with a word where something is hidden, or with the values once they were asked for. */
export function Veiled({ text, values, other }: { text: string; values?: string[]; other?: string }): ReactNode {
    const { t } = useWords();
    const parts = text.split(seal);
    if (parts.length === 1) return text;
    const before = other?.split(seal).filter((_, i) => i % 2) ?? [];
    return parts.map((part, i) =>
        i % 2 === 0 ? (
            <Fragment key={i}>{part}</Fragment>
        ) : values ? (
            <Fragment key={i}>{values[(i - 1) / 2]}</Fragment>
        ) : (
            <span key={i} className='filesx-veil'>
                {t(before.length && !before.includes(part) ? 'hidden_changed' : 'hidden')}
            </span>
        )
    );
}

/** What is hidden in one line, and the button that asks for it. */
export function useReveal(text: string, source: Source, line: number) {
    const { uuid } = useCurrentServerRequired().attributes;
    const { t } = useWords();
    const [seen, setSeen] = useState<Seen | null>(null);
    const [busy, setBusy] = useState(false);
    const press = async () => {
        if (seen) return setSeen(null);
        setBusy(true);
        try {
            setSeen((await http.post<Seen>(`${address(uuid)}/reveal`, { ...source, line })).data);
        } catch (error) {
            toast.error(why(error));
        } finally {
            setBusy(false);
        }
    };
    const button = seal.test(text) && (
        <button type='button' className='filesx-show' disabled={busy} aria-label={t(seen ? 'hide_line' : 'reveal_line', { line })} onClick={() => void press()}>
            {t(seen ? 'hide' : 'reveal')}
        </button>
    );
    return { seen, button };
}

/** A whole text with nothing beside it. Only lines that hide something are more than text. */
export function Plain({ text, source }: { text: string; source: Source }) {
    const parts: ReactNode[] = [];
    let quiet = '';
    text.split(/\r\n|\n|\r/).forEach((line, i) => {
        if (!seal.test(line)) return void (quiet += `${line}\n`);
        parts.push(quiet, <PlainLine key={i} text={line} source={source} line={i + 1} />, '\n');
        quiet = '';
    });
    return (
        <pre className='filesx-plain-text' dir='ltr' tabIndex={0}>
            {...parts}
            {quiet}
        </pre>
    );
}

function PlainLine({ text, source, line }: { text: string; source: Source; line: number }) {
    const { seen, button } = useReveal(text, source, line);
    return (
        <>
            <Veiled text={text} values={seen?.values} /> {button}
        </>
    );
}
