import { Alert, Button, Dialog, Icon, Spinner, toast, useCurrentServerRequired, useServerPermission } from '@pterodactyl/sdk';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeftRight, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { why, type About } from '../api';
import { kindOf as checked, type Mistake } from '../check';
import { findMistake } from '../mistake';
import { nameOf } from '../paths';
import { useWords } from '../words';
import { dropDraft, draftOf, keepDraft, mark, setBeside, useDesk } from './desk';
import { kindOf } from './kinds';
import { useOpenFile } from './open';
import Plain, { type PlainHandle } from './Plain';
import { plain, readText, withEnds, write } from './save';

const View = lazy(() => import('../views/View'));

/** The second place of the desk: a text to write in, or whatever our views can show. */
export default function Beside({ path, main, about }: { path: string; main: string; about: About }) {
    const { uuid, identifier } = useCurrentServerRequired().attributes;
    const { t } = useWords();
    const open = useOpenFile(identifier, about);
    const text = kindOf(path) === 'text';
    const swap = async () => {
        setBeside(uuid, main || null);
        await open(path);
    };
    return (
        <section className='filesx-beside' aria-label={t('beside')}>
            <header>
                <bdi dir='ltr' title={`/${path}`}>
                    {nameOf(path)}
                </bdi>
                {main && (
                    <button type='button' className='filesx-plain' aria-label={t('swap')} title={t('swap')} onClick={() => void swap()}>
                        <Icon icon={ArrowLeftRight} className='filesx:size-4' aria-hidden />
                    </button>
                )}
                <button type='button' className='filesx-plain' aria-label={t('close_beside')} title={t('close_beside')} onClick={() => setBeside(uuid, null)}>
                    <Icon icon={X} className='filesx:size-4' aria-hidden />
                </button>
            </header>
            {text ? (
                <Text key={path} path={path} />
            ) : (
                <Suspense fallback={<Wait />}>
                    <View key={path} path={path} about={about} />
                </Suspense>
            )}
        </section>
    );
}

const Wait = () => (
    <div className='filesx:flex filesx:justify-center filesx:py-12'>
        <Spinner />
    </div>
);

function Text({ path }: { path: string }) {
    const { uuid } = useCurrentServerRequired().attributes;
    const { t } = useWords();
    const { data, error, isPending, refetch } = useQuery({ queryKey: ['files', uuid, 'beside', path], queryFn: () => readText(uuid, path), staleTime: 0, gcTime: 0, retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false });
    if (isPending) return <Wait />;
    if (data === undefined)
        return (
            <div className='filesx-beside-wrong'>
                <Alert type='danger'>{why(error)}</Alert>
                <Button color='grey' isSecondary onClick={() => void refetch()}>
                    {t('again')}
                </Button>
            </div>
        );
    return <Writing path={path} loaded={data} />;
}

function Writing({ path, loaded }: { path: string; loaded: string }) {
    const { uuid } = useCurrentServerRequired().attributes;
    const { t } = useWords();
    const readOnly = !useServerPermission('file.update');
    const { changed } = useDesk(uuid);
    const editor = useRef<PlainHandle>(null);
    // What the file holds as far as we know: as it was read, then as it was saved.
    const saved = useRef(loaded);
    const [first] = useState(() => plain((!readOnly && draftOf(uuid, path)?.text) || loaded));
    const [other, setOther] = useState(() => {
        const draft = readOnly ? null : draftOf(uuid, path);
        return !!draft && draft.base !== mark(loaded);
    });
    const [saving, setSaving] = useState(false);
    const [mistake, setMistake] = useState<Mistake | null>(null);
    const [clash, setClash] = useState(false);
    const late = useRef<ReturnType<typeof setTimeout>>(undefined);
    const [turn, setTurn] = useState(0);
    const [start, setStart] = useState(first);

    const keep = () => {
        clearTimeout(late.current);
        late.current = undefined;
        const now = editor.current?.read();
        if (now === undefined || readOnly) return;
        if (now === plain(saved.current)) dropDraft(uuid, path);
        else keepDraft(uuid, path, { text: now, base: mark(saved.current) });
    };
    const latest = useRef(keep);
    latest.current = keep;
    // What was typed a moment ago is kept, too, when this place is given to another file.
    useEffect(() => {
        const now = () => late.current !== undefined && latest.current();
        window.addEventListener('pagehide', now);
        return () => {
            window.removeEventListener('pagehide', now);
            now();
        };
    }, []);

    const save = async (sure = false, anyway = false) => {
        if (readOnly || saving) return;
        const now = editor.current?.read() ?? '';
        setSaving(true);
        try {
            const found = sure ? null : await findMistake(uuid, checked(nameOf(path)), now);
            if (found) return setMistake(found);
            if (!anyway) {
                // Somebody else, or the server itself, may have written since. That would be lost without a word.
                const there = await readText(uuid, path).catch(() => null);
                if (there !== null && there !== saved.current) return setClash(true);
            }
            const out = withEnds(now, saved.current || loaded);
            await write(uuid, path, out);
            saved.current = out;
            setOther(false);
            keep();
            toast.success(t('saved', { name: nameOf(path) }));
        } catch (error) {
            toast.error(why(error));
        } finally {
            setSaving(false);
        }
    };
    const takeFile = () => {
        dropDraft(uuid, path);
        setOther(false);
        setStart(plain(saved.current));
        setTurn(turn + 1);
    };
    const line = mistake?.line ?? 1;
    return (
        <>
            {other && <Changed onTake={takeFile} onKeep={() => setOther(false)} />}
            <Plain
                key={turn}
                ref={editor}
                name={nameOf(path)}
                first={start}
                readOnly={readOnly}
                label={nameOf(path)}
                onSave={() => void save()}
                onChange={() => {
                    clearTimeout(late.current);
                    late.current = setTimeout(() => latest.current(), 300);
                }}
            />
            {!readOnly && (
                <footer>
                    <span className='filesx-help' role='status'>
                        {changed.includes(path) ? t('not_saved') : ''}
                    </span>
                    <Button isLoading={saving} disabled={saving} onClick={() => void save()}>
                        {t('save')}
                    </Button>
                </footer>
            )}
            <Dialog open={mistake !== null} onClose={() => setMistake(null)} title={t('mistake_title')}>
                {mistake && (
                    <p>
                        {t('line', { line: mistake.line })} {t(`check_${mistake.key}`, mistake.values)}
                    </p>
                )}
                <p className='filesx-help'>{t('mistake_help')}</p>
                <Dialog.Footer>
                    <div className='filesx-acts'>
                        <Button
                            color='grey'
                            isSecondary
                            onClick={() => {
                                setMistake(null);
                                void save(true);
                            }}
                        >
                            {t('save_anyway')}
                        </Button>
                        <Button
                            onClick={() => {
                                setMistake(null);
                                setTimeout(() => editor.current?.toLine(line), 250);
                            }}
                        >
                            {t('show_line')}
                        </Button>
                    </div>
                </Dialog.Footer>
            </Dialog>
            <Dialog open={clash} onClose={() => setClash(false)} title={t('clash_title')}>
                <p className='filesx-asked'>{t('clash_help')}</p>
                <Dialog.Footer>
                    <div className='filesx-acts'>
                        <Button color='grey' isSecondary onClick={() => setClash(false)}>
                            {t('cancel')}
                        </Button>
                        <Button
                            color='red'
                            onClick={() => {
                                setClash(false);
                                void save(true, true);
                            }}
                        >
                            {t('write_over')}
                        </Button>
                    </div>
                </Dialog.Footer>
            </Dialog>
        </>
    );
}

/** Said once when a text that was not saved comes back and the file is another one meanwhile. */
export function Changed({ onTake, onKeep }: { onTake: () => void; onKeep: () => void }) {
    const { t } = useWords();
    return (
        <div className='filesx-changed' role='status'>
            <span className='filesx-dot' aria-hidden />
            <p>{t('changed_since')}</p>
            <button type='button' className='filesx-quiet' onClick={onKeep}>
                {t('keep_mine')}
            </button>
            <button type='button' className='filesx-quiet' onClick={onTake}>
                {t('take_file')}
            </button>
        </div>
    );
}
