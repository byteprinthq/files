import { Alert, Button, Spinner, useCurrentServerRequired, useServerPermission } from '@pterodactyl/sdk';
import { useEffect, useState, type ReactNode } from 'react';
import { toFile, why, type About } from '../api';
import { kindOf } from '../desk/kinds';
import { asText, sniff, Trouble } from '../formats/bytes.ts';
import { Go } from '../Go';
import { bytes } from '../when';
import { useWords } from '../words';
import Archive from './Archive';
import End, { Ending } from './End';
import { openFile, Problem, Reader, type Opened } from './load';
import { Pdf, Picture, Sound, Video } from './Media';
import Nbt from './Nbt';
import Sqlite from './Sqlite';

type Shown = 'picture' | 'sound' | 'video' | 'pdf' | 'archive' | 'nbt' | 'sqlite' | 'text' | 'ending';
interface Ready {
    shown: Shown;
    file: Opened;
    reader: Reader | null;
    /** Tables that wait beside the database for being written into it. */
    wal: Uint8Array | null;
    text?: Uint8Array;
}
const readers = new Set<Shown>(['archive', 'nbt', 'sqlite']);
/** The end of a packed log is what one looks for. */
const UNPACKED = 64 * 1024 * 1024;

export default function View({ path, about, how }: { path: string; about: About; how?: 'end' }) {
    const { t } = useWords();
    if (how === 'end') return about.parts.tail ? <End key={path} path={path} /> : <Alert type='info'>{t('no_view')}</Alert>;
    if (!about.parts.open) return <Alert type='info'>{t('no_view')}</Alert>;
    return <Open key={path} path={path} about={about} />;
}

function Open({ path, about }: { path: string; about: About }) {
    const { uuid, identifier } = useCurrentServerRequired().attributes;
    const { t } = useWords();
    const [ready, setReady] = useState<Ready | null>(null);
    const [error, setError] = useState<unknown>(null);
    const [step, setStep] = useState<[number, number] | null>(null);
    const [turn, setTurn] = useState(0);
    useEffect(() => {
        const stop = new AbortController();
        let reader: Reader | null = null;
        let shown = 0;
        setReady(null);
        setError(null);
        setStep(null);
        void (async () => {
            try {
                const file = await openFile(uuid, path, stop.signal, (got, of) => {
                    // Not for every piece that comes, or the page draws more than it loads.
                    if (Date.now() - shown < 150) return;
                    shown = Date.now();
                    setStep([got, of]);
                });
                const ready = await look(uuid, path, file, stop.signal);
                reader = ready.reader;
                if (stop.signal.aborted) reader?.end();
                else setReady(ready);
            } catch (error) {
                if (!stop.signal.aborted) setError(error);
            }
        })();
        return () => {
            stop.abort();
            reader?.end();
        };
    }, [uuid, path, turn]);
    const again = () => setTurn((turn) => turn + 1);

    if (error) return <Wrong error={error} onAgain={again} path={path} about={about} />;
    if (!ready)
        return (
            <div className='filesx-view-wait' role='status'>
                <Spinner />
                {step && <p>{step[1] ? t('loaded_of', { got: bytes(step[0]), of: bytes(step[1]) }) : bytes(step[0])}</p>}
            </div>
        );
    const { file, reader, shown } = ready;
    if (shown === 'archive' && reader) return <Archive path={path} reader={reader} />;
    if (shown === 'nbt' && reader) return <Nbt path={path} reader={reader} original={file.bytes} most={about.edit} onReload={again} />;
    if (shown === 'sqlite' && reader) return <Sqlite reader={reader} wal={ready.wal} onReload={again} far={!file.bytes} />;
    if (shown === 'ending') return <Ending bytes={ready.text ?? new Uint8Array()} />;
    if (shown === 'text' || !file.bytes)
        return (
            <Alert type='info'>
                {t(file.bytes ? 'is_text' : 'no_view')}{' '}
                {file.bytes && (
                    <Go destination={toFile(identifier, path)} className='filesx-quiet'>
                        {t('open_editor')}
                    </Go>
                )}
            </Alert>
        );
    if (shown === 'picture') return <Picture path={path} bytes={file.bytes} />;
    if (shown === 'sound') return <Sound path={path} bytes={file.bytes} />;
    if (shown === 'video') return <Video path={path} bytes={file.bytes} />;
    return <Pdf path={path} bytes={file.bytes} />;
}

/** What the file is: by its name first, but never against its first bytes. */
async function look(uuid: string, path: string, file: Opened, signal: AbortSignal): Promise<Ready> {
    const named = kindOf(path);
    const head = await file.read(0, Math.min(file.size, 1024));
    const found = sniff(head);
    const plain = (shown: Shown): Ready => ({ shown, file, reader: null, wal: null });
    if (!file.size) throw new Problem('other_kind');
    if (named === 'picture' || named === 'sound' || named === 'video') return plain(named);
    if (found === 'picture') return plain('picture');
    if (found === 'pdf') return plain('pdf');
    if (named === 'pdf') throw new Problem('other_kind');
    let shown: Shown | null = found === 'sqlite' ? 'sqlite' : found === 'zip' || found === 'tar' || named === 'archive' ? 'archive' : named === 'nbt' ? 'nbt' : null;
    if (named === 'sqlite' && shown !== 'sqlite') shown = null;
    if (!shown && (found === 'gzip' || found === 'zlib')) {
        const reader = new Reader(file);
        try {
            if (found === 'gzip') {
                const text = await reader.ask('gunzip', { most: UNPACKED });
                if (sniff(text.subarray(0, 512)) === 'tar') shown = 'archive';
                else if (asText(text.subarray(0, 4096), true) !== null) return { ...plain('ending'), text };
            }
            shown ??= 'nbt';
        } finally {
            reader.end();
        }
    }
    if (!shown) {
        // .dat and names nobody knows: often a text after all.
        if (asText(head, file.size > head.length) !== null) return plain('text');
        throw new Problem('other_kind');
    }
    if (shown === 'nbt' && named === 'nbt' && !found && asText(head, file.size > head.length) !== null && head[0] !== 10) return plain('text');
    const wal =
        shown === 'sqlite'
            ? await openFile(uuid, `${path}-wal`, signal).then(
                  (one) => one.bytes,
                  () => null
              )
            : null;
    if (!readers.has(shown)) return plain(shown);
    return { shown, file, reader: new Reader(file), wal };
}

export function Wrong({ error, onAgain, path, about }: { error: unknown; onAgain?: () => void; path?: string; about?: About }) {
    const { t } = useWords();
    const { identifier } = useCurrentServerRequired().attributes;
    const reads = useServerPermission('file.read-content');
    const known = error instanceof Problem || error instanceof Trouble;
    const said: ReactNode = known ? t(`view_${error.reason}`, { most: bytes(error instanceof Problem ? error.most : 0) }) : why(error);
    return (
        <div className='filesx-view-wrong'>
            <Alert type={known ? 'info' : 'danger'}>{said}</Alert>
            <div className='filesx-acts'>
                {path && reads && about && known && ['too_large', 'other_kind'].includes(error.reason) && about.parts.tail && (
                    <Go destination={{ extension: 'files', screen: 'view', params: { id: identifier }, search: { file: path, how: 'end' } }} className='filesx-quiet'>
                        {t('see_end')}
                    </Go>
                )}
                {onAgain && (
                    <Button color='grey' isSecondary onClick={onAgain}>
                        {t('again')}
                    </Button>
                )}
            </div>
        </div>
    );
}
