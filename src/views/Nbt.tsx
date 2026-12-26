import { Alert, Button, Dialog, Icon, Input, Label, Spinner, toast, useCurrentServerRequired, useNavigationBlocker, useServerPermission } from '@pterodactyl/sdk';
import { ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { why } from '../api';
import { onLeave } from '../desk/leave';
import { write } from '../desk/save';
import { Trouble } from '../formats/bytes.ts';
import type { TagSeen } from '../formats/talk.ts';
import { nameOf } from '../paths';
import { bytes as sized, count } from '../when';
import { useWords } from '../words';
import { openFile, Problem, type Reader } from './load';
import { Wrong } from './View';

const STEP = 200;
const FOUND = 200;
const holds = (tag: TagSeen) => tag.kind === 'compound' || tag.kind === 'list';
const isArray = (tag: TagSeen) => tag.kind === 'bytes' || tag.kind === 'ints' || tag.kind === 'longs';

interface Props {
    path: string;
    reader: Reader;
    /** The file as it came, to see before saving whether somebody else wrote into it. */
    original: Uint8Array | null;
    most: number;
    onReload: () => void;
}
const same = (one: Uint8Array, other: Uint8Array) => one.length === other.length && one.every((byte, i) => byte === other[i]);

/** Data of Minecraft (NBT) as a tree. A value is changed at its place; everything else in the file stays as it is, byte for byte. */
export default function Nbt({ path, reader, original, most, onReload }: Props) {
    const { uuid } = useCurrentServerRequired().attributes;
    const { t, locale } = useWords();
    const updates = useServerPermission('file.update') && !!original && original.length <= most;
    const [file, setFile] = useState<{ pack: string | null; little: boolean; root: TagSeen } | null>(null);
    const [error, setError] = useState<unknown>(null);
    const [text, setText] = useState('');
    const [found, setFound] = useState<{ way: number[]; names: string[]; tag: TagSeen }[] | null>(null);
    const [edited, setEdited] = useState<{ way: number[]; tag: TagSeen } | null>(null);
    const [changes, setChanges] = useState(0);
    const [turn, setTurn] = useState(0);
    const [saving, setSaving] = useState(false);
    const [clash, setClash] = useState(false);
    const [asking, setAsking] = useState(false);
    const saved = useRef(original);
    const answer = useRef<((go: boolean) => void) | null>(null);

    useEffect(() => {
        reader.ask('nbt', null).then(setFile, setError);
    }, [reader]);
    useEffect(() => {
        const wanted = text.trim();
        if (!wanted || !file) return setFound(null);
        let gone = false;
        const late = setTimeout(() => {
            reader.ask('find', { text: wanted, most: FOUND }).then(
                (found) => !gone && setFound(found),
                (error) => !gone && setError(error)
            );
        }, 200);
        return () => {
            gone = true;
            clearTimeout(late);
        };
    }, [text, reader, file, turn]);
    const dirty = changes > 0;
    const may = async () => {
        if (!still.current) return true;
        answer.current?.(false);
        setAsking(true);
        const go = await new Promise<boolean>((resolve) => (answer.current = resolve));
        answer.current = null;
        setAsking(false);
        // Asked once is enough.
        if (go) still.current = false;
        return go;
    };
    const asked = useRef(may);
    asked.current = may;
    const still = useRef(dirty);
    useEffect(() => void (still.current = dirty), [dirty]);
    useNavigationBlocker(() => still.current, { confirm: () => asked.current() });
    useEffect(() => onLeave(() => asked.current()), []);

    if (error) return <Wrong error={error} />;
    if (!file)
        return (
            <div className='filesx-view-wait'>
                <Spinner />
            </div>
        );
    const save = async (anyway = false) => {
        setSaving(true);
        try {
            if (!anyway) {
                const there = await openFile(uuid, path, new AbortController().signal);
                if (!there.bytes || !saved.current || !same(there.bytes, saved.current)) return setClash(true);
            }
            const out = await reader.ask('written', null);
            await write(uuid, path, new Blob([out as Uint8Array<ArrayBuffer>]));
            saved.current = out;
            setChanges(0);
            toast.success(t('saved', { name: nameOf(path) }));
        } catch (error) {
            toast.error(error instanceof Trouble || error instanceof Problem ? t(`view_${error.reason}`, { most: sized(most) }) : why(error));
        } finally {
            setSaving(false);
        }
    };
    const edit = updates ? (way: number[], tag: TagSeen) => setEdited({ way, tag }) : undefined;
    return (
        <div className='filesx-nbt'>
            <div className='filesx-view-head'>
                <p className='filesx-help'>{t(updates ? 'nbt_help' : 'nbt_read')}</p>
                <Input type='search' value={text} onChange={(event) => setText(event.target.value)} placeholder={t('nbt_find')} aria-label={t('nbt_find')} className='filesx-view-find' />
            </div>
            {found ? (
                found.length ? (
                    <>
                        <ul className='filesx-tags' dir='ltr'>
                            {found.map(({ way, names, tag }) => (
                                <li key={way.join()}>
                                    <Tag reader={reader} way={way} tag={tag} label={names.join(' / ')} depth={0} onEdit={edit} />
                                </li>
                            ))}
                        </ul>
                        {found.length === FOUND && <p className='filesx-help'>{t('only_first', { count: count(FOUND, locale) })}</p>}
                    </>
                ) : (
                    <Alert type='info'>{t('nothing_found')}</Alert>
                )
            ) : (
                <div className='filesx-tags' dir='ltr'>
                    <Inside key={turn} reader={reader} way={[]} total={file.root.count ?? 0} depth={0} onEdit={edit} />
                </div>
            )}
            {dirty && (
                <footer className='filesx-view-save'>
                    <span className='filesx-help' role='status'>
                        {t('not_saved')}
                    </span>
                    <Button color='grey' isSecondary disabled={saving} onClick={onReload}>
                        {t('throw_away')}
                    </Button>
                    <Button isLoading={saving} disabled={saving} onClick={() => void save()}>
                        {t('save')}
                    </Button>
                </footer>
            )}
            {edited && (
                <Edit
                    key={edited.way.join()}
                    tag={edited.tag}
                    onClose={() => setEdited(null)}
                    onSave={async (typed) => {
                        const fresh = await reader.ask('change', { way: edited.way, typed }).catch(() => null);
                        if (!fresh) return false;
                        if (fresh.value !== edited.tag.value) {
                            setChanges(changes + 1);
                            setTurn(turn + 1);
                        }
                        setEdited(null);
                        return true;
                    }}
                />
            )}
            <Dialog open={clash} onClose={() => setClash(false)} title={t('clash_title')}>
                <p>{t('clash_help')}</p>
                <Dialog.Footer>
                    <div className='filesx-acts'>
                        <Button
                            color='grey'
                            isSecondary
                            onClick={() => {
                                setClash(false);
                                void save(true);
                            }}
                        >
                            {t('write_over')}
                        </Button>
                        <Button onClick={onReload}>{t('take_file')}</Button>
                    </div>
                </Dialog.Footer>
            </Dialog>
            <Dialog open={asking} onClose={() => answer.current?.(false)} title={t('close_title', { name: nameOf(path) })}>
                <p>{t('close_help')}</p>
                <Dialog.Footer>
                    <div className='filesx-acts'>
                        <Button color='grey' isSecondary onClick={() => answer.current?.(true)}>
                            {t('throw_away')}
                        </Button>
                        <Button onClick={() => answer.current?.(false)}>{t('stay_here')}</Button>
                    </div>
                </Dialog.Footer>
            </Dialog>
        </div>
    );
}

interface Shared {
    reader: Reader;
    way: number[];
    depth: number;
    onEdit?: (way: number[], tag: TagSeen) => void;
}
/** What is in one compound or list, some at a time. */
function Inside({ reader, way, total, depth, onEdit }: Shared & { total: number }) {
    const { t, locale } = useWords();
    const [tags, setTags] = useState<TagSeen[]>([]);
    const [most, setMost] = useState(STEP);
    const [error, setError] = useState<unknown>(null);
    const place = way.join();
    useEffect(() => {
        let gone = false;
        reader.ask('tags', { way: place ? place.split(',').map(Number) : [], from: 0, most }).then(
            (tags) => !gone && setTags(tags),
            (error) => !gone && setError(error)
        );
        return () => void (gone = true);
    }, [reader, place, most]);
    if (error) return <Wrong error={error} />;
    return (
        <ul>
            {tags.map((tag) => (
                <li key={tag.at}>
                    <Tag reader={reader} way={[...way, tag.at]} tag={tag} depth={depth} alone={total === 1 && way.length < 2} onEdit={onEdit} />
                </li>
            ))}
            {total > most && (
                <li>
                    <button type='button' className='filesx-quiet' onClick={() => setMost(most + STEP * 5)}>
                        {t('more_rows', { count: count(total - most, locale) })}
                    </button>
                </li>
            )}
        </ul>
    );
}
function Tag({ reader, way, tag, label, depth, alone = false, onEdit }: Shared & { tag: TagSeen; label?: string; alone?: boolean }) {
    const { t, locale } = useWords();
    // Most files hold one group with everything in it: nobody has to open that first.
    const [open, setOpen] = useState(alone && holds(tag) && !!tag.count);
    const [numbers, setNumbers] = useState<string[] | null>(null);
    const opens = holds(tag) || isArray(tag);
    const press = () => {
        if (opens) setOpen(!open);
        if (isArray(tag) && !numbers) void reader.ask('numbers', { way, most: 256 }).then(setNumbers, () => setNumbers([]));
    };
    const name = label ?? tag.name ?? String(tag.at);
    return (
        <>
            <div className='filesx-tag' data-kind={tag.kind} style={{ paddingInlineStart: depth * 18 }}>
                {opens ? (
                    <button type='button' className='filesx-tag-name' aria-expanded={open} disabled={!tag.count} onClick={press}>
                        <Icon icon={ChevronRight} data-open={open || undefined} aria-hidden />
                        <span>{name}</span>
                    </button>
                ) : (
                    <span className='filesx-tag-name'>{name}</span>
                )}
                <span className='filesx-tag-kind'>{t(`nbt_${tag.kind}`)}</span>
                {opens ? (
                    <span className='filesx-tag-value'>{count(tag.count ?? 0, locale)}</span>
                ) : onEdit ? (
                    <button type='button' className='filesx-tag-value filesx-tag-edit' title={t('nbt_change')} onClick={() => onEdit(way, tag)}>
                        {tag.value === '' ? t('nbt_nothing') : tag.value.slice(0, 300)}
                    </button>
                ) : (
                    <span className='filesx-tag-value'>{tag.value.slice(0, 300)}</span>
                )}
            </div>
            {open && holds(tag) && <Inside reader={reader} way={way} total={tag.count ?? 0} depth={depth + 1} onEdit={onEdit} />}
            {open && isArray(tag) && numbers && (
                <p className='filesx-tag-numbers' style={{ paddingInlineStart: (depth + 1) * 18 }}>
                    {numbers.join('  ')}
                    {(tag.count ?? 0) > numbers.length && ` … ${count((tag.count ?? 0) - numbers.length, locale)}`}
                </p>
            )}
        </>
    );
}

function Edit({ tag, onClose, onSave }: { tag: TagSeen; onClose: () => void; onSave: (typed: string) => Promise<boolean> }) {
    const { t } = useWords();
    const [typed, setTyped] = useState(tag.value);
    const [wrong, setWrong] = useState(false);
    const long = tag.kind === 'text' && (tag.value.length > 60 || tag.value.includes('\n'));
    const change = (value: string) => {
        setTyped(value);
        setWrong(false);
    };
    return (
        <Dialog open onClose={onClose} title={t('nbt_change')}>
            <form
                id='filesx-tag'
                className='filesx-form'
                onSubmit={(event) => {
                    event.preventDefault();
                    void onSave(typed).then((fine) => setWrong(!fine));
                }}
            >
                <div>
                    <Label htmlFor='filesx-value'>
                        <bdi dir='ltr'>{tag.name ?? tag.at}</bdi> ({t(`nbt_${tag.kind}`)})
                    </Label>
                    {long ? (
                        <textarea id='filesx-value' dir='ltr' rows={8} value={typed} onChange={(event) => change(event.target.value)} className='filesx-area' />
                    ) : (
                        <Input id='filesx-value' dir='ltr' autoFocus value={typed} onChange={(event) => change(event.target.value)} aria-invalid={wrong} />
                    )}
                </div>
                {wrong && <Alert type='danger'>{t(tag.kind === 'text' ? 'nbt_long_text' : 'nbt_no_fit', { kind: t(`nbt_${tag.kind}`) })}</Alert>}
            </form>
            <Dialog.Footer>
                <div className='filesx-acts'>
                    <Button form='filesx-tag' type='submit'>
                        {t('nbt_take')}
                    </Button>
                </div>
            </Dialog.Footer>
        </Dialog>
    );
}
