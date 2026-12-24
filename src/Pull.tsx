import { Alert, Button, http, Icon, Input, invalidateServerData, Label, ProgressBar, toast, useCurrentServerRequired, useServerResources } from '@pterodactyl/sdk';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { bytes } from './when';
import { address, toFolder, why } from './api';
import Sure from './Sure';
import { Go } from './Go';
import { clean } from './paths';
import { useWords } from './words';

interface Loading {
    id: string;
    name: string;
    folder: string;
    size: number;
    host: string;
    by: string;
    state: 'running' | 'done' | 'failed' | 'stopped';
    percent: number;
    part?: boolean;
}
interface List {
    ready: boolean;
    message?: string;
    files: Loading[];
    megabytes?: number;
}
interface Seen {
    url: string;
    name: string;
    size: number;
    host: string;
}

export default function Pull({ folder }: { folder: string }) {
    const { uuid, limits } = useCurrentServerRequired().attributes;
    const { t } = useWords();
    const [url, setUrl] = useState('');
    const [seen, setSeen] = useState<Seen | null>(null);
    const [name, setName] = useState('');
    const [to, setTo] = useState(folder);
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState<string | null>(null);
    const [asking, setAsking] = useState(false);
    const { data: used } = useServerResources(uuid, (data) => data.attributes.resources.disk_bytes);
    const { data, refetch } = useQuery({
        queryKey: ['files', uuid, 'pull'],
        queryFn: async () => (await http.post<List>(`${address(uuid)}/pull/state`)).data,
        refetchInterval: (query) => (query.state.data?.files.some((one) => one.state === 'running') ? 1500 : false),
    });

    // Something ended while the page was open: the file manager has something new to show.
    const before = useRef(new Map<string, string>());
    useEffect(() => {
        const ended = data?.files.filter((one) => one.state !== 'running' && before.current.get(one.id) === 'running') ?? [];
        before.current = new Map(data?.files.map((one) => [one.id, one.state]));
        if (ended.length) void invalidateServerData(uuid, ['files', 'resources']);
    }, [data, uuid]);

    const room = limits.disk > 0 && used !== undefined ? limits.disk * 1024 * 1024 - used : null;
    const full = seen !== null && room !== null && seen.size > room;

    const look = async (event: FormEvent) => {
        event.preventDefault();
        setBusy(true);
        setProblem(null);
        setSeen(null);
        try {
            const { data } = await http.post<Omit<Seen, 'url'>>(`${address(uuid)}/pull/look`, { url: url.trim() }, { timeout: 60_000 });
            setSeen({ ...data, url: url.trim() });
            setName(data.name);
        } catch (error) {
            setProblem(why(error));
        } finally {
            setBusy(false);
        }
    };
    const start = async (replace = false) => {
        if (!seen) return;
        setBusy(true);
        setProblem(null);
        try {
            await http.post(`${address(uuid)}/pull`, { url: seen.url, folder: clean(to), name: name.trim(), replace }, { timeout: 60_000 });
            setAsking(false);
            setSeen(null);
            setUrl('');
            await refetch();
        } catch (error) {
            const response = (error as { response?: { status?: number; data?: { exists?: boolean } } }).response;
            if (response?.status === 409 && response.data?.exists) setAsking(true);
            else {
                setAsking(false);
                setProblem(why(error));
            }
        } finally {
            setBusy(false);
        }
    };
    const stop = async (one: Loading) => {
        try {
            await http.delete(`${address(uuid)}/pull/${one.id}`);
        } catch (error) {
            toast.error(why(error));
        }
        void refetch();
    };

    return (
        <div className='filesx:flex filesx:flex-col filesx:gap-4'>
            {data && !data.ready && (
                <Alert type='warning' className='filesx-pull-off'>
                    {data.message}
                </Alert>
            )}
            <form className='filesx-form filesx-box' onSubmit={look}>
                <div>
                    <Label htmlFor='filesx-url'>{t('address')}</Label>
                    <div className='filesx:flex filesx:flex-col filesx:gap-3 filesx:sm:flex-row'>
                        <Input
                            id='filesx-url'
                            className='filesx:flex-1'
                            type='url'
                            inputMode='url'
                            dir='ltr'
                            placeholder='https://example.com/world.zip'
                            value={url}
                            maxLength={2048}
                            autoComplete='off'
                            disabled={data?.ready === false}
                            aria-describedby='filesx-url-help'
                            onChange={(event) => {
                                setUrl(event.target.value);
                                setSeen(null);
                                setProblem(null);
                            }}
                        />
                        <Button type='submit' className='filesx-look' color={seen ? 'grey' : 'primary'} isSecondary={seen !== null} disabled={!url.trim() || data?.ready === false} isLoading={busy && !seen}>
                            {t('look')}
                        </Button>
                    </div>
                    <p id='filesx-url-help' className='filesx-help'>
                        {t('address_help')} {data?.megabytes ? t('address_most', { size: bytes(data.megabytes * 1024 * 1024) }) : ''}
                    </p>
                </div>
                {problem && (
                    <Alert type='danger' className='filesx-problem filesx-rise'>
                        {problem}
                    </Alert>
                )}
            </form>
            {seen && (
                <form
                    className='filesx-seen filesx-form filesx-box filesx-rise'
                    onSubmit={(event) => {
                        event.preventDefault();
                        void start();
                    }}
                >
                    <p className='filesx:tabular-nums'>{t('seen', { size: bytes(seen.size), host: seen.host })}</p>
                    <div className='filesx:grid filesx:gap-3 filesx:sm:grid-cols-2'>
                        <div>
                            <Label htmlFor='filesx-name'>{t('name')}</Label>
                            <Input id='filesx-name' dir='ltr' value={name} maxLength={255} onChange={(event) => setName(event.target.value)} />
                        </div>
                        <div>
                            <Label htmlFor='filesx-to'>{t('to_folder')}</Label>
                            <Input id='filesx-to' dir='ltr' value={to} placeholder={t('root')} maxLength={2048} onChange={(event) => setTo(event.target.value)} />
                        </div>
                    </div>
                    {full && (
                        <Alert type='warning' className='filesx-full'>
                            {t('no_room', { room: bytes(Math.max(0, room)) })}
                        </Alert>
                    )}
                    <div className='filesx:flex filesx:justify-end'>
                        <Button type='submit' className='filesx-fetch' disabled={!name.trim() || full} isLoading={busy}>
                            {t('fetch')}
                        </Button>
                    </div>
                </form>
            )}
            {(data?.files.length ?? 0) > 0 && (
                <section className='filesx-loads filesx-box' aria-label={t('loads')}>
                    <ul>{data?.files.map((one) => <Load key={one.id} one={one} onStop={() => void stop(one)} />)}</ul>
                </section>
            )}
            <Sure danger open={asking} onClose={() => setAsking(false)} title={t('replace_title', { name })} yes={t('replace')} busy={busy} onYes={() => void start(true)}>
                {t('replace_help')}
            </Sure>
        </div>
    );
}

function Load({ one, onStop }: { one: Loading; onStop: () => void }) {
    const { identifier } = useCurrentServerRequired().attributes;
    const { t, locale } = useWords();
    const runs = one.state === 'running';
    return (
        <li className='filesx-load' data-state={one.state}>
            <span className='filesx-dot' aria-hidden />
            <div className='filesx:min-w-0 filesx:flex-1'>
                <p className='filesx:flex filesx:flex-wrap filesx:items-baseline filesx:gap-x-3'>
                    <Go destination={toFolder(identifier, one.folder)} className='filesx-name' title={t('open_folder')}>
                        <bdi dir='ltr'>{one.folder ? `${one.folder}/${one.name}` : one.name}</bdi>
                    </Go>
                    <span className='filesx:text-sm filesx:tabular-nums filesx-soft' role='status'>
                        {runs ? t('loading', { percent: new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(one.percent), size: bytes(one.size) }) : t(one.state === 'failed' && one.part ? 'load_part' : `load_${one.state}`, { size: bytes(one.size) })}
                    </span>
                </p>
                {runs && <ProgressBar value={one.percent} tone='accent' label={one.name} className='filesx:mt-2' />}
            </div>
            <button type='button' className='filesx-plain' aria-label={runs ? t('stop') : t('off_list')} title={runs ? t('stop') : t('off_list')} onClick={onStop}>
                <Icon icon={X} className='filesx:size-4' aria-hidden />
            </button>
        </li>
    );
}
