import { Alert, Button, Card, http, Icon, Spinner, useCurrentServerRequired } from '@pterodactyl/sdk';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { File, Folder } from 'lucide-react';
import { Fragment, useRef, useState } from 'react';
import { address, toFolder, toTool, why } from './api';
import { Go } from './Go';
import { folderOf, join, nameOf } from './paths';
import { bytes, count, when } from './when';
import { useWords } from './words';

interface Entry {
    name: string;
    folder: boolean;
    size: number;
    trash: boolean;
}
type Sizes =
    | { ready: false; message: string }
    | { ready: true; folder: string; size: number; entries: Entry[]; more: boolean; early: boolean; biggest: { path: string; size: number }[]; files: number; disk: number; at: string };

const STEP = 50;

export default function Space({ folder }: { folder: string }) {
    const { uuid, identifier } = useCurrentServerRequired().attributes;
    const { t, locale } = useWords();
    const fresh = useRef(false);
    const { data, error, isPending, isFetching, isPlaceholderData, refetch } = useQuery({
        queryKey: ['files', uuid, 'space', folder],
        queryFn: async () => (await http.post<Sizes>(`${address(uuid)}/space`, { folder, again: fresh.current }, { timeout: 60_000 })).data,
        placeholderData: keepPreviousData,
        staleTime: 60_000,
        retry: false,
    });
    const again = () => {
        fresh.current = true;
        void refetch().finally(() => (fresh.current = false));
    };

    if (isPending)
        return (
            <div className='filesx-counting filesx:flex filesx:flex-col filesx:items-center filesx:gap-3 filesx:py-16 filesx-soft'>
                <Spinner />
                <p>{t('counting')}</p>
            </div>
        );
    if (!data)
        return (
            <Card className='filesx-problem'>
                <div className='filesx:flex filesx:flex-wrap filesx:items-center filesx:justify-between filesx:gap-4'>
                    <p>{why(error)}</p>
                    <div className='filesx:flex filesx:gap-2'>
                        {folder && (
                            <Go destination={toTool(identifier, 'space')} className='filesx-quiet'>
                                {t('root')}
                            </Go>
                        )}
                        <Button onClick={() => void refetch()}>{t('again')}</Button>
                    </div>
                </div>
            </Card>
        );
    if (!data.ready)
        return (
            <Alert type='info' className='filesx-no-program'>
                {t('no_sizes')} {data.message}
            </Alert>
        );

    const steps = folder.split('/').filter(Boolean);

    return (
        <div className='filesx:flex filesx:flex-col filesx:gap-4' aria-busy={isFetching}>
            <div className='filesx-where filesx:flex filesx:flex-wrap filesx:items-center filesx:justify-between filesx:gap-3'>
                <nav className='filesx-steps' aria-label={t('folder')}>
                    <Go destination={toTool(identifier, 'space')} aria-current={steps.length ? undefined : 'page'}>
                        {t('root')}
                    </Go>
                    {steps.map((step, i) => (
                        <Fragment key={i}>
                            <span aria-hidden>/</span>
                            <Go destination={toTool(identifier, 'space', { folder: steps.slice(0, i + 1).join('/') })} aria-current={i === steps.length - 1 ? 'page' : undefined}>
                                <bdi dir='ltr'>{step}</bdi>
                            </Go>
                        </Fragment>
                    ))}
                </nav>
                <Button size='small' color='grey' isSecondary className='filesx-again' isLoading={isFetching} onClick={again}>
                    {t('count_again')}
                </Button>
            </div>
            {data.early && (
                <Alert type='warning' className='filesx-early'>
                    {t('early_sizes')}
                </Alert>
            )}
            <div className='filesx-sizes' data-old={isPlaceholderData || undefined}>
                <section className='filesx-box filesx-tree'>
                    <header>
                        <h2 className='filesx-heading filesx:tabular-nums'>{bytes(data.size)}</h2>
                        <p className='filesx:text-sm filesx-soft filesx:tabular-nums'>
                            {t('holds', { files: count(data.files, locale) })}
                            {!folder && data.disk > 0 && ` ${data.size > 0 && data.size / data.disk < 0.01 ? t('of_disk_little', { disk: bytes(data.disk) }) : t('of_disk', { percent: count(Math.round((data.size / data.disk) * 100), locale), disk: bytes(data.disk) })}`} {t('counted', { when: when(data.at, locale) })}
                        </p>
                    </header>
                    <Entries key={data.folder} data={data} id={identifier} />
                </section>
                {data.biggest.length > 0 && (
                    <section className='filesx-box filesx-biggest'>
                        <h2 className='filesx-heading'>{t('biggest')}</h2>
                        <ol>
                            {data.biggest.map((one) => (
                                <li key={one.path}>
                                    <Go destination={toFolder(identifier, folderOf(one.path))} className='filesx-big' title={t('open_folder')}>
                                        <span className='filesx:min-w-0 filesx:flex-1'>
                                            <bdi className='filesx-big-name' dir='ltr'>
                                                {nameOf(one.path)}
                                            </bdi>
                                            <bdi className='filesx-big-place' dir='ltr'>
                                                {folderOf(one.path) || t('root')}
                                            </bdi>
                                        </span>
                                        <span className='filesx:shrink-0 filesx:tabular-nums'>{bytes(one.size)}</span>
                                    </Go>
                                </li>
                            ))}
                        </ol>
                    </section>
                )}
            </div>
        </div>
    );
}

function Entries({ data, id }: { data: Extract<Sizes, { ready: true }>; id: string }) {
    const { t, locale } = useWords();
    const [shown, setShown] = useState(STEP);

    if (!data.entries.length) return <p className='filesx-none filesx:py-6 filesx:text-center filesx-soft'>{t('empty')}</p>;
    return (
        <>
            <ul>
                {data.entries.slice(0, shown).map((one) => {
                    const percent = data.size ? (one.size / data.size) * 100 : 0;
                    const inner = (
                        <>
                            <Icon icon={one.folder ? Folder : File} className='filesx:size-4 filesx:shrink-0 filesx-soft' aria-hidden />
                            <span className='filesx:min-w-0 filesx:flex-1'>
                                <span className='filesx:flex filesx:items-baseline filesx:justify-between filesx:gap-3'>
                                    <bdi className='filesx-entry-name' dir='ltr'>
                                        {one.trash ? t('trash') : one.name}
                                    </bdi>
                                    <span className='filesx:shrink-0 filesx:text-sm filesx:tabular-nums'>
                                        {bytes(one.size)}
                                        <span className='filesx-percent'>{percent >= 1 || !one.size ? `${count(Math.round(percent), locale)}%` : `\u2066<${count(1, locale)}%\u2069`}</span>
                                    </span>
                                </span>
                                {/* Says the same as the number beside it: the part of this folder. */}
                                <span className='filesx-bar' aria-hidden>
                                    <span style={{ transform: `scaleX(${Math.max(one.size ? 0.004 : 0, percent / 100)})` }} />
                                </span>
                            </span>
                        </>
                    );
                    return (
                        <li key={one.name}>
                            {one.trash ? (
                                <div className='filesx-entry'>{inner}</div>
                            ) : (
                                <Go destination={one.folder ? toTool(id, 'space', { folder: join(data.folder, one.name) }) : toFolder(id, data.folder)} className='filesx-entry' data-folder={one.folder || undefined}>
                                    {inner}
                                </Go>
                            )}
                        </li>
                    );
                })}
            </ul>
            {data.entries.length > shown ? (
                <button type='button' className='filesx-quiet' onClick={() => setShown(shown + STEP * 4)}>
                    {t('show_more', { count: count(data.entries.length - shown, locale) })}
                </button>
            ) : (
                data.more && <p className='filesx:pt-3 filesx:text-sm filesx-soft'>{t('more_entries')}</p>
            )}
        </>
    );
}
