import { Alert, Button, Card, cn, http, Input, invalidateServerData, Label, Select, Spinner, toast, useCurrentServerRequired, useDebouncedCallback, usePanelNavigate, useServerPermission } from '@pterodactyl/sdk';
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { address, toFile, toTool, why, type Version } from './api';
import Sure from './Sure';
import { Go } from './Go';
import Compare from './Compare';
import { folderOf, nameOf } from './paths';
import { bytes, count, exactly, when } from './when';
import { Plain } from './Veil';
import { useWords } from './words';

interface Limits {
    days: number;
    count: number;
    kilobytes: number;
}
interface Files extends Limits {
    files: { path: string; versions: number; at: string }[];
    more: boolean;
    /** The newest version when the list was made. */
    last: number;
}
interface One {
    version: Version;
    text: string;
    now: string | null;
    now_size: number;
    why: 'gone' | 'not_text' | 'too_big' | 'offline' | null;
}

export default function Versions({ file }: { file: string }) {
    return file ? <OfFile key={file} file={file} /> : <AllFiles />;
}

const Trouble = ({ error, again }: { error: unknown; again: () => unknown }) => {
    const { t } = useWords();
    return (
        <Card className='filesx-problem'>
            <div className='filesx:flex filesx:flex-wrap filesx:items-center filesx:justify-between filesx:gap-4'>
                <p>{why(error)}</p>
                <Button onClick={() => void again()}>{t('again')}</Button>
            </div>
        </Card>
    );
};
const Waiting = () => (
    <div className='filesx:flex filesx:justify-center filesx:py-12'>
        <Spinner />
    </div>
);
const Explained = ({ limits }: { limits: Limits }) => {
    const { t, locale } = useWords();
    return (
        <p className='filesx-help filesx-versions-help'>
            {t('versions_help')} {t(limits.days ? 'versions_limits' : 'versions_limits_forever', { count: count(limits.count, locale), days: count(limits.days, locale), size: bytes(limits.kilobytes * 1024) })} <strong className='filesx-stay'>{t('versions_stay')}</strong>
        </p>
    );
};

function AllFiles() {
    const { uuid, identifier } = useCurrentServerRequired().attributes;
    const { t, locale } = useWords();
    const [search, setSearch] = useState('');
    const type = useDebouncedCallback((text: string) => setSearch(text.trim()), 250);
    const { data, error, isPending, refetch, fetchNextPage, hasNextPage, isFetchingNextPage } = useInfiniteQuery({
        queryKey: ['files', uuid, 'versions', 'all', search],
        queryFn: async ({ pageParam }) => (await http.get<Files>(`${address(uuid)}/versions`, { params: { search: search || undefined, page: pageParam } })).data,
        initialPageParam: 1,
        getNextPageParam: (last, all) => (last.more ? all.length + 1 : undefined),
        placeholderData: keepPreviousData,
    });

    const canForget = useServerPermission('file.delete');
    const client = useQueryClient();
    // Holds the newest version the person was shown: one that is made while the question is open stays.
    const [asking, setAsking] = useState(0);
    const [busy, setBusy] = useState(false);
    const clear = async () => {
        setBusy(true);
        try {
            await http.delete(`${address(uuid)}/versions`, { data: { all: true, last: asking } });
            toast.success(t('cleared'));
            setAsking(0);
            await client.invalidateQueries({ queryKey: ['files', uuid, 'versions'] });
        } catch (error) {
            toast.error(why(error));
        } finally {
            setBusy(false);
        }
    };

    if (isPending) return <Waiting />;
    if (!data) return <Trouble error={error} again={refetch} />;
    const files = data.pages.flatMap((page) => page.files);
    return (
        <div className='filesx:flex filesx:flex-col filesx:gap-4'>
            <Explained limits={data.pages[0]} />
            {(files.length > 0 || search) && <Input type='search' className='filesx-versions-search' aria-label={t('search_file')} placeholder={t('search_file')} onChange={(event) => type(event.target.value)} />}
            {!files.length ? (
                <p className='filesx-none filesx-box filesx:text-center'>{search ? t('none') : t('no_versions')}</p>
            ) : (
                <ul className='filesx-box filesx-versioned'>
                    {files.map((one) => (
                        <li key={one.path}>
                            <Go destination={toTool(identifier, 'versions', { file: one.path })} className='filesx-big'>
                                <span className='filesx:min-w-0 filesx:flex-1'>
                                    <bdi className='filesx-big-name' dir='ltr'>
                                        {nameOf(one.path)}
                                    </bdi>
                                    <bdi className='filesx-big-place' dir='ltr'>
                                        {folderOf(one.path) || t('root')}
                                    </bdi>
                                </span>
                                <span className='filesx:shrink-0 filesx:text-end filesx:text-sm filesx:tabular-nums filesx-soft'>
                                    {t('versions_count', { count: count(one.versions, locale) })}
                                    <br />
                                    <time dateTime={one.at} title={exactly(one.at, locale)}>
                                        {when(one.at, locale)}
                                    </time>
                                </span>
                            </Go>
                        </li>
                    ))}
                </ul>
            )}
            {canForget && files.length > 0 && !search && (
                <Button size='small' color='grey' isSecondary className='filesx-clear' onClick={() => setAsking(data.pages[0].last)}>
                    {t('clear')}
                </Button>
            )}
            <Sure danger open={asking > 0} onClose={() => setAsking(0)} title={t('clear_all_title')} yes={t('clear')} busy={busy} onYes={() => void clear()}>
                {t('clear_all_help')}
            </Sure>
            {hasNextPage && (
                <Button color='grey' isSecondary isLoading={isFetchingNextPage} onClick={() => void fetchNextPage()}>
                    {t('show_more_files')}
                </Button>
            )}
        </div>
    );
}

function OfFile({ file }: { file: string }) {
    const { uuid, identifier } = useCurrentServerRequired().attributes;
    const { t, locale } = useWords();
    const client = useQueryClient();
    const navigate = usePanelNavigate();
    const canBring = useServerPermission('file.update');
    const canForget = useServerPermission('file.delete');
    const [picked, setPicked] = useState<number | null>(null);
    const [other, setOther] = useState<string>('now');
    const [asking, setAsking] = useState<'bring' | 'forget' | 'clear' | null>(null);
    const [busy, setBusy] = useState(false);

    const { data, error, isPending, refetch } = useQuery({
        queryKey: ['files', uuid, 'versions', 'of', file],
        queryFn: async () => (await http.get<{ versions: Version[] } & Limits>(`${address(uuid)}/versions`, { params: { file } })).data,
    });
    const versions = data?.versions ?? [];
    const open = versions.find((one) => one.id === picked) ?? versions[0];
    const against = other !== 'now' && versions.some((one) => String(one.id) === other && one.id !== open?.id) ? Number(other) : null;
    const load = (id: number, alone: boolean) => ({
        queryKey: ['files', uuid, 'versions', 'one', id, alone],
        queryFn: async () => (await http.post<One>(`${address(uuid)}/versions/${id}/read`, { alone })).data,
        retry: false,
    });
    const one = useQuery({ ...load(open?.id ?? 0, false), enabled: open !== undefined });
    const second = useQuery({ ...load(against ?? 0, true), enabled: against !== null });

    /** To the second, and numbered when two were made in the same one. */
    const label = (version: Version) => {
        const same = versions.filter((one) => one.at === version.at);
        return exactly(version.at, locale) + (same.length > 1 ? ` (${count(same.length - same.indexOf(version), locale)}/${count(same.length, locale)})` : '');
    };
    const done = async (work: () => Promise<unknown>, said: string) => {
        setBusy(true);
        try {
            await work();
            toast.success(said);
            setAsking(null);
            setPicked(null);
            await client.invalidateQueries({ queryKey: ['files', uuid, 'versions'] });
            return true;
        } catch (error) {
            toast.error(why(error));
            return false;
        } finally {
            setBusy(false);
        }
    };
    const bring = async () => {
        if (await done(() => http.post(`${address(uuid)}/versions/${open.id}`), t('brought'))) {
            await invalidateServerData(uuid, ['files']);
            void navigate(toFile(identifier, file));
        }
    };

    const text = against !== null ? second.data?.text : (one.data?.now ?? undefined);
    return (
        <div className='filesx:flex filesx:flex-col filesx:gap-4'>
            <div className='filesx:flex filesx:flex-wrap filesx:items-center filesx:justify-between filesx:gap-3'>
                <h2 className='filesx-heading filesx:min-w-0 filesx:break-all'>
                    <bdi dir='ltr'>{file}</bdi>
                </h2>
                <div className='filesx:flex filesx:gap-4'>
                    <Go destination={toTool(identifier, 'versions')} className='filesx-quiet'>
                        {t('all_files')}
                    </Go>
                    <Go destination={toFile(identifier, file)} className='filesx-quiet'>
                        {t('open_file')}
                    </Go>
                </div>
            </div>
            {data && <Explained limits={data} />}
            {canForget && versions.length > 1 && (
                <Button size='small' color='grey' isSecondary className='filesx-clear' onClick={() => setAsking('clear')}>
                    {t('clear')}
                </Button>
            )}
            {isPending ? (
                <Waiting />
            ) : !data ? (
                <Trouble error={error} again={refetch} />
            ) : !open ? (
                <p className='filesx-none filesx-box filesx:text-center'>{t('no_versions_file')}</p>
            ) : (
                <div className='filesx-history'>
                    <ul className='filesx-picks' aria-label={t('tab_versions')}>
                        {versions.map((version) => (
                            <li key={version.id}>
                                <button type='button' className='filesx-pick' aria-pressed={version.id === open.id} onClick={() => setPicked(version.id)}>
                                    <time dateTime={version.at} title={when(version.at, locale)}>
                                        {label(version)}
                                    </time>
                                    <span className='filesx:text-sm filesx:tabular-nums filesx-soft'>
                                        {version.by ? t('before_saving', { size: bytes(version.size), name: `\u2068${version.by}\u2069` }) : bytes(version.size)}
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                    <section className='filesx-box filesx:min-w-0'>
                        <div className='filesx-compare-head'>
                            {versions.length > 1 && (
                                <div className='filesx:min-w-0 filesx:flex-1 filesx:sm:max-w-72'>
                                    <Label htmlFor='filesx-with'>{t('compare_with')}</Label>
                                    <Select id='filesx-with' value={against === null ? 'now' : String(against)} onChange={(value) => setOther(String(value))} options={[{ value: 'now', label: t('now') }, ...versions.filter((version) => version.id !== open.id).map((version) => ({ value: String(version.id), label: label(version) }))]} />
                                </div>
                            )}
                            <div className='filesx-compare-acts'>
                                {canForget && (
                                    <Button size='small' color='grey' isSecondary className='filesx-forget' onClick={() => setAsking('forget')}>
                                        {t('forget')}
                                    </Button>
                                )}
                                {canBring && (
                                    <Button size='small' className='filesx-bring' disabled={!one.data} onClick={() => setAsking('bring')}>
                                        {t('bring')}
                                    </Button>
                                )}
                            </div>
                        </div>
                        {one.isPending || (against !== null && second.isPending) ? (
                            <Waiting />
                        ) : one.error || (against !== null && second.error) ? (
                            <Alert type='danger'>{why(one.error ?? second.error)}</Alert>
                        ) : (
                            <div key={`${open.id}-${other}`} className={cn('filesx-rise')}>
                                {against === null && one.data?.why && (
                                    <Alert type='info' className='filesx-now filesx:mb-3'>
                                        {t(`now_${one.data.why}`)}
                                    </Alert>
                                )}
                                {text !== undefined && one.data ? <Compare before={one.data.text} after={text} sources={[{ version: open.id }, against === null ? { file } : { version: against }]} titles={[label(open), against === null ? t('now') : label(versions.find((version) => version.id === against)!)]} /> : one.data && <Plain text={one.data.text} source={{ version: open.id }} />}
                            </div>
                        )}
                    </section>
                </div>
            )}
            <Sure open={asking === 'bring'} onClose={() => setAsking(null)} title={t('bring_title')} yes={t('bring')} busy={busy} onYes={() => void bring()}>
                {t(one.data?.why === 'gone' ? 'bring_gone' : one.data?.now !== null && (one.data?.now_size ?? 0) <= (data?.kilobytes ?? 0) * 1024 ? 'bring_help' : 'bring_lost', { file })}
            </Sure>
            <Sure danger open={asking === 'forget'} onClose={() => setAsking(null)} title={t('forget_title')} yes={t('forget')} busy={busy} onYes={() => void done(() => http.delete(`${address(uuid)}/versions/${open.id}`), t('forgotten'))}>
                {t('forget_help')}
            </Sure>
            <Sure danger open={asking === 'clear'} onClose={() => setAsking(null)} title={t('clear_file_title')} yes={t('clear')} busy={busy} onYes={() => void done(() => http.delete(`${address(uuid)}/versions`, { data: { file, last: versions[0].id } }), t('cleared'))}>
                {t('clear_file_help', { file: `\u2068${file}\u2069` })}
            </Sure>
        </div>
    );
}
