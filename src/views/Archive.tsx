import { Alert, Button, Dialog, http, Icon, Input, Label, Spinner, toast, useCurrentServerRequired, useServerPermission } from '@pterodactyl/sdk';
import { useQuery } from '@tanstack/react-query';
import { Download, File, Folder, FolderInput } from 'lucide-react';
import { useDeferredValue, useMemo, useState } from 'react';
import { why } from '../api';
import { safe } from '../formats/archive.ts';
import { asText, Trouble } from '../formats/bytes.ts';
import { folderOf, join, nameOf, pictureKind } from '../paths';
import { bytes, count, exactly } from '../when';
import { useWords } from '../words';
import type { Reader } from './load';
import { Problem } from './load';
import { useAddress } from './Media';
import { putFile } from './put';
import { Wrong } from './View';
import { inFolder, named, type Row } from './way';

const STEP = 300;
/** One file out of it, in the memory of this browser. */
const TAKE = 256 * 1024 * 1024;
const LOOK = 2 * 1024 * 1024;

/** What is in an archive, without unpacking it: only the one file that is asked for is taken out. */
export default function Archive({ path, reader }: { path: string; reader: Reader }) {
    const { t, locale } = useWords();
    const { data: entries, error, isPending } = useQuery({ queryKey: ['files', 'archive', reader.id], queryFn: () => reader.ask('archive', null), gcTime: 0, staleTime: Infinity, retry: false });
    const [folder, setFolder] = useState('');
    const [text, setText] = useState('');
    const wanted = useDeferredValue(text.trim());
    const [shown, setShown] = useState(STEP);
    const [seen, setSeen] = useState<Row | null>(null);
    const [target, setTarget] = useState<Row | null>(null);
    const [busy, setBusy] = useState<number | null>(null);
    const creates = useServerPermission('file.create');
    const rows = useMemo(() => (!entries ? [] : wanted ? named(entries, wanted, 2000) : inFolder(entries, folder)), [entries, folder, wanted]);

    if (isPending)
        return (
            <div className='filesx-view-wait'>
                <Spinner />
            </div>
        );
    if (!entries) return <Wrong error={error} />;
    const files = entries.filter((one) => !one.folder);
    const go = (next: string) => {
        setFolder(next);
        setShown(STEP);
    };
    const take = async (row: Row) => {
        setBusy(row.at);
        try {
            saveAs(await reader.ask('take', { at: row.at, most: TAKE }), nameOf(row.path));
        } catch (error) {
            toast.error(error instanceof Trouble || error instanceof Problem ? t(`view_${error.reason}`, { most: bytes(TAKE) }) : why(error));
        } finally {
            setBusy(null);
        }
    };
    const parts = folder ? folder.split('/') : [];
    return (
        <div className='filesx-archive'>
            <div className='filesx-view-head'>
                <p className='filesx-help'>{t('archive_sum', { files: count(files.length, locale), size: bytes(files.reduce((sum, one) => sum + one.size, 0)) })}</p>
                <Input type='search' value={text} onChange={(event) => setText(event.target.value)} placeholder={t('archive_find')} aria-label={t('archive_find')} className='filesx-view-find' />
            </div>
            {!wanted && (
                <nav className='filesx-view-way' dir='ltr' aria-label={t('folders')}>
                    <button type='button' className='filesx-quiet' onClick={() => go('')} aria-current={folder ? undefined : 'true'}>
                        <bdi>{nameOf(path)}</bdi>
                    </button>
                    {parts.map((name, i) => (
                        <button key={i} type='button' className='filesx-quiet' onClick={() => go(parts.slice(0, i + 1).join('/'))} aria-current={i === parts.length - 1 || undefined}>
                            /<bdi>{name}</bdi>
                        </button>
                    ))}
                </nav>
            )}
            {!rows.length ? (
                <Alert type='info'>{t(wanted ? 'archive_none' : 'archive_empty')}</Alert>
            ) : (
                <ul className='filesx-inside'>
                    {rows.slice(0, shown).map((row) => (
                        <li key={`${row.at} ${row.path}`}>
                            <button type='button' className='filesx-inside-name' disabled={!row.folder && !!row.closed} onClick={() => (row.folder ? go(row.path) : setSeen(row))}>
                                <Icon icon={row.folder ? Folder : File} aria-hidden />
                                <bdi dir='ltr' title={row.path}>
                                    {row.name}
                                </bdi>
                            </button>
                            {row.closed && <span className='filesx-help'>{t(`archive_${row.closed}`)}</span>}
                            <span className='filesx-help filesx-inside-time'>{row.modified ? exactly(new Date(row.modified * 1000).toISOString(), locale) : ''}</span>
                            <span className='filesx-help filesx-inside-size'>{bytes(row.size)}</span>
                            <span className='filesx-inside-acts'>
                                {!row.folder && !row.closed && (
                                    <>
                                        <button type='button' className='filesx-plain' disabled={busy !== null} aria-label={t('take_out', { name: nameOf(row.path) })} title={t('take_out', { name: nameOf(row.path) })} onClick={() => void take(row)}>
                                            {busy === row.at ? <Spinner size='small' /> : <Icon icon={Download} className='filesx:size-4' aria-hidden />}
                                        </button>
                                        {creates && (
                                            <button type='button' className='filesx-plain' aria-label={t('put_out', { name: nameOf(row.path) })} title={t('put_out', { name: nameOf(row.path) })} onClick={() => setTarget(row)}>
                                                <Icon icon={FolderInput} className='filesx:size-4' aria-hidden />
                                            </button>
                                        )}
                                    </>
                                )}
                            </span>
                        </li>
                    ))}
                </ul>
            )}
            {rows.length > shown && (
                <Button color='grey' isSecondary onClick={() => setShown(shown + STEP)}>
                    {t('more_rows', { count: count(rows.length - shown, locale) })}
                </Button>
            )}
            {seen && <Look key={seen.at} row={seen} reader={reader} onClose={() => setSeen(null)} onTake={() => void take(seen)} />}
            {target && <Put key={target.at} row={target} archive={path} reader={reader} onClose={() => setTarget(null)} />}
        </div>
    );
}

export function saveAs(bytes: Uint8Array, name: string) {
    // Never as the kind it is, so no browser opens it in the name of the panel.
    const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/octet-stream' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function Look({ row, reader, onClose, onTake }: { row: Row; reader: Reader; onClose: () => void; onTake: () => void }) {
    const { t } = useWords();
    const picture = pictureKind(row.path);
    const { data, error, isPending } = useQuery({ queryKey: ['files', 'inside', row.at, reader.id], queryFn: () => reader.ask('take', { at: row.at, most: picture ? 16 * 1024 * 1024 : LOOK }), gcTime: 0, staleTime: Infinity, retry: false });
    const text = data && !picture ? asText(data) : null;
    return (
        <Dialog open onClose={onClose} title={<bdi dir='ltr'>{nameOf(row.path)}</bdi>}>
            <div className='filesx-preview'>
                {isPending ? (
                    <div className='filesx-view-wait'>
                        <Spinner />
                    </div>
                ) : !data ? (
                    <Alert type='info'>{error instanceof Trouble || error instanceof Problem ? t(`view_${error.reason}`, { most: bytes(LOOK) }) : why(error)}</Alert>
                ) : picture ? (
                    <Small bytes={data} type={picture} name={row.path} />
                ) : text !== null ? (
                    <pre className='filesx-plain-text' dir='ltr' tabIndex={0}>
                        {text}
                    </pre>
                ) : (
                    <Alert type='info'>{t('inside_no_text')}</Alert>
                )}
            </div>
            <Dialog.Footer>
                <div className='filesx-acts'>
                    <Button onClick={onTake}>{t('download')}</Button>
                </div>
            </Dialog.Footer>
        </Dialog>
    );
}
function Small({ bytes, type, name }: { bytes: Uint8Array; type: string; name: string }) {
    const url = useAddress(bytes, type);
    return <figure>{url && <img src={url} alt={nameOf(name)} />}</figure>;
}

/** Into a folder of the server, under the name it has. The archive's own idea of a place does not count. */
function Put({ row, archive, reader, onClose }: { row: Row; archive: string; reader: Reader; onClose: () => void }) {
    const { uuid } = useCurrentServerRequired().attributes;
    const { t } = useWords();
    const changes = useServerPermission('file.update');
    const name = nameOf(safe(nameOf(row.path)) ?? '');
    const [folder, setFolder] = useState(folderOf(archive));
    const [busy, setBusy] = useState(false);
    const [there, setThere] = useState(false);
    const [problem, setProblem] = useState('');
    const put = async () => {
        setBusy(true);
        setProblem('');
        try {
            const place = folder.split('/').filter(Boolean).join('/');
            if (!there) {
                const { data } = await http.get<{ data: { attributes: { name: string } }[] }>(`/api/client/servers/${uuid}/files/list`, { params: { directory: `/${place}` } });
                if (data.data.some((one) => one.attributes.name === name)) return setThere(true);
            }
            await putFile(uuid, place, name, await reader.ask('take', { at: row.at, most: TAKE }));
            toast.success(t('put_done', { name: join(place, name) }));
            onClose();
        } catch (error) {
            setProblem(error instanceof Trouble || error instanceof Problem ? t(`view_${error.reason}`, { most: bytes(TAKE) }) : why(error));
        } finally {
            setBusy(false);
        }
    };
    return (
        <Dialog open onClose={onClose} title={t('put_title')}>
            <form
                className='filesx-form'
                id='filesx-put'
                onSubmit={(event) => {
                    event.preventDefault();
                    void put();
                }}
            >
                <p>
                    <bdi dir='ltr'>{name || row.path}</bdi>
                </p>
                <div>
                    <Label htmlFor='filesx-put-folder'>{t('put_folder')}</Label>
                    <Input
                        id='filesx-put-folder'
                        dir='ltr'
                        value={folder}
                        onChange={(event) => {
                            setFolder(event.target.value);
                            setThere(false);
                        }}
                    />
                </div>
                {there && <Alert type='warning'>{t('put_there')}</Alert>}
                {!name && <Alert type='warning'>{t('put_name')}</Alert>}
                {problem && <Alert type='danger'>{problem}</Alert>}
            </form>
            <Dialog.Footer>
                <div className='filesx-acts'>
                    <Button form='filesx-put' type='submit' isLoading={busy} disabled={busy || !name || (there && !changes)}>
                        {t(there ? 'put_over' : 'put_here')}
                    </Button>
                </div>
            </Dialog.Footer>
        </Dialog>
    );
}
