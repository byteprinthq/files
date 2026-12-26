import { Alert, Button, Spinner, useCurrentServerRequired, http } from '@pterodactyl/sdk';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { address, why } from '../api';
import { asText } from '../formats/bytes.ts';
import { bytes as sized } from '../when';
import { useWords } from '../words';

interface Tail {
    /** How large the file is, and where in it `text` begins. */
    size: number;
    from: number;
    /** base64: half a letter at the edge must not be lost on the way. */
    data: string;
    /** Read at its place through the program on the node. Without it the panel has to let the whole file pass by. */
    near: boolean;
}
const STEP = 256 * 1024;
/** So much text is on the page at most; more of it makes a browser slow. */
const HOLD = 4 * 1024 * 1024;

const decode = (data: string) => Uint8Array.from(atob(data), (sign) => sign.charCodeAt(0));
/** Whole lines only: the first one is cut unless the file begins there. */
export function linesOf(bytes: Uint8Array, whole: boolean): { text: string; skipped: number } {
    let start = 0;
    if (!whole) {
        const cut = bytes.indexOf(10);
        start = cut < 0 || cut > 65536 ? 0 : cut + 1;
    }
    return { text: new TextDecoder().decode(bytes.subarray(start)), skipped: start };
}
// Colours that programs write for a console, and other signs that are not to be seen.
const quiet = (text: string) => text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').replace(/\r(?!\n)/g, '\n');

/** The end of a file that is too large for the editor, and more of it upwards. */
export default function End({ path }: { path: string }) {
    const { uuid } = useCurrentServerRequired().attributes;
    const { t } = useWords();
    const [held, setHeld] = useState<{ size: number; from: number; bytes: Uint8Array; near: boolean } | null>(null);
    const [error, setError] = useState<unknown>(null);
    const [busy, setBusy] = useState(true);
    const [follow, setFollow] = useState(false);
    const now = useRef(held);
    now.current = held;
    const ask = useCallback(async (more: { before?: number; after?: number }) => (await http.post<Tail>(`${address(uuid)}/tail`, { file: path, length: STEP, ...more }, { timeout: 60_000 })).data, [uuid, path]);
    const load = useCallback(async () => {
        setBusy(true);
        setError(null);
        try {
            const tail = await ask({});
            setHeld({ size: tail.size, from: tail.from, bytes: decode(tail.data), near: tail.near });
        } catch (error) {
            setError(error);
        } finally {
            setBusy(false);
        }
    }, [ask]);
    useEffect(() => void load(), [load]);
    const earlier = async () => {
        const held = now.current;
        if (!held) return;
        setBusy(true);
        try {
            const tail = await ask({ before: held.from });
            const more = decode(tail.data);
            const bytes = new Uint8Array(Math.min(HOLD, more.length + held.bytes.length));
            bytes.set(more);
            bytes.set(held.bytes.subarray(0, bytes.length - more.length), more.length);
            setHeld({ ...held, from: tail.from, bytes });
        } catch (error) {
            setError(error);
        } finally {
            setBusy(false);
        }
    };
    useEffect(() => {
        if (!follow) return;
        let gone = false;
        let late: ReturnType<typeof setTimeout>;
        const look = async () => {
            const held = now.current;
            // A page nobody sees asks for nothing.
            if (held && !document.hidden) {
                try {
                    const end = held.from + held.bytes.length;
                    const tail = await ask({ after: end });
                    if (gone) return;
                    // Shorter than before: the server began a new log.
                    if (tail.size < end) return void load();
                    const more = decode(tail.data);
                    if (more.length) {
                        const all = new Uint8Array(held.bytes.length + more.length);
                        all.set(held.bytes);
                        all.set(more, held.bytes.length);
                        const cut = Math.max(0, all.length - HOLD);
                        // What was skipped because so much came at once is not glued together: then the end is read anew.
                        if (tail.from !== end) setHeld({ ...held, size: tail.size, from: tail.from, bytes: more });
                        else setHeld({ ...held, size: tail.size, from: held.from + cut, bytes: all.subarray(cut) });
                    }
                } catch (error) {
                    if (gone) return;
                    setError(error);
                    return setFollow(false);
                }
            }
            if (!gone) late = setTimeout(() => void look(), 2000);
        };
        void look();
        return () => {
            gone = true;
            clearTimeout(late);
        };
    }, [follow, ask, load]);

    if (!held)
        return error ? (
            <div className='filesx-view-wrong'>
                <Alert type='danger'>{why(error)}</Alert>
                <Button color='grey' isSecondary onClick={() => void load()}>
                    {t('again')}
                </Button>
            </div>
        ) : (
            <div className='filesx-view-wait' role='status'>
                <Spinner />
                <p>{t('tail_wait')}</p>
            </div>
        );
    const { text, skipped } = linesOf(held.bytes, held.from === 0);
    if (held.bytes.subarray(0, 4096).includes(0)) return <Alert type='info'>{t('tail_no_text')}</Alert>;
    return (
        <div className='filesx-end'>
            <div className='filesx-view-head'>
                <p className='filesx-help'>
                    {held.from + skipped > 0 ? t('tail_shown', { shown: sized(held.bytes.length - skipped), size: sized(held.size) }) : t('tail_all', { size: sized(held.size) })} {!held.near && held.from > 0 && t('tail_far')}
                </p>
                <div className='filesx-acts'>
                    <Button color='grey' isSecondary disabled={busy || follow} onClick={() => void load()}>
                        {t('look_again')}
                    </Button>
                    {held.near && (
                        <Button color={follow ? 'primary' : 'grey'} isSecondary aria-pressed={follow} onClick={() => setFollow(!follow)}>
                            {t(follow ? 'tail_stop' : 'tail_follow')}
                        </Button>
                    )}
                </div>
            </div>
            {error !== null && <Alert type='danger'>{why(error)}</Alert>}
            <Scroll text={quiet(text)} place={held.from} follow={follow} />
            {held.near && held.from > 0 && (
                <Button color='grey' isSecondary disabled={busy || held.bytes.length + STEP > HOLD} isLoading={busy} onClick={() => void earlier()}>
                    {t(held.bytes.length + STEP > HOLD ? 'tail_full' : 'tail_earlier')}
                </Button>
            )}
        </div>
    );
}

/** Stays at the end while more comes, unless somebody scrolled up to read. */
function Scroll({ text, place, follow }: { text: string; place: number; follow?: boolean }) {
    const { t } = useWords();
    const box = useRef<HTMLPreElement>(null);
    const last = useRef({ place, height: 0, end: true });
    useLayoutEffect(() => {
        const one = box.current;
        if (!one) return;
        const { height, end, place: before } = last.current;
        if (place < before) one.scrollTop += one.scrollHeight - height;
        else if (end || (!follow && height === 0)) one.scrollTop = one.scrollHeight;
        last.current = { place, height: one.scrollHeight, end: last.current.end };
    }, [text, place, follow]);
    return (
        <pre
            ref={box}
            className='filesx-plain-text filesx-tail'
            dir='ltr'
            tabIndex={0}
            aria-label={t('preview')}
            onScroll={({ currentTarget: one }) => void (last.current.end = one.scrollHeight - one.scrollTop - one.clientHeight < 40)}
        >
            {text}
        </pre>
    );
}

/** What was packed, at its end. */
export function Ending({ bytes }: { bytes: Uint8Array }) {
    const { t } = useWords();
    const cut = Math.max(0, bytes.length - 1024 * 1024);
    const { text } = linesOf(bytes.subarray(cut), cut === 0);
    return (
        <div className='filesx-end'>
            <p className='filesx-help'>{cut ? t('tail_shown', { shown: sized(bytes.length - cut), size: sized(bytes.length) }) : t('tail_all', { size: sized(bytes.length) })}</p>
            <Scroll text={asText(bytes.subarray(0, 4096), true) === null ? '' : quiet(text)} place={cut} />
        </div>
    );
}
