import { useEffect, useRef } from 'react';
import { Alert, Button, Card, PageHeading, ServerContentBlock, Spinner, useCurrentServerRequired, usePanelLocation } from '@pterodactyl/sdk';
import { toTool, useAbout, why, type Tab } from './api';
import { Go } from './Go';
import { clean } from './paths';
import Pull from './Pull';
import Search from './Search';
import Space from './Space';
import Versions from './Versions';
import { useWords } from './words';

const tabs: Tab[] = ['search', 'space', 'pull', 'versions'];

export default function Page() {
    const { uuid, identifier } = useCurrentServerRequired().attributes;
    const { t, ready } = useWords();
    const { data, error, isPending, refetch } = useAbout(uuid);
    const search = usePanelLocation().search as Record<string, unknown>;
    // The address of the page holds what is open, so a link and the back button work.
    const word = (key: string) => (typeof search[key] === 'string' || typeof search[key] === 'number' ? String(search[key]) : '');
    const open = tabs.filter((tab) => data?.parts[tab]);
    const wanted = tabs.find((one) => one === word('tab'));
    // A link can lead to a part this person may not use. Then the page says so and shows the way to the others.
    const closed = wanted !== undefined && !open.includes(wanted);
    const tab = closed ? undefined : (wanted ?? open[0]);
    const folder = clean(word('folder'));
    // On a phone the tabs scroll sideways: the open one is brought into sight.
    const row = useRef<HTMLElement>(null);
    useEffect(() => {
        row.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, [tab, ready, isPending]);

    // Without its words the page would show their names.
    if (!ready)
        return (
            <div className='filesx-loading filesx:flex filesx:justify-center filesx:py-16' aria-busy>
                <Spinner />
            </div>
        );
    return (
        <ServerContentBlock title={t('title')}>
            <PageHeading title={t('title')} description={t('about')} />
            {isPending ? (
                <div className='filesx-loading filesx:flex filesx:justify-center filesx:py-16'>
                    <Spinner />
                </div>
            ) : !data ? (
                <Card className='filesx-problem'>
                    <div className='filesx:flex filesx:flex-wrap filesx:items-center filesx:justify-between filesx:gap-4'>
                        <p>{why(error)}</p>
                        <Button onClick={() => void refetch()}>{t('again')}</Button>
                    </div>
                </Card>
            ) : !open.length ? (
                <Alert type='info' className='filesx-nothing'>
                    {t('nothing_here')}
                </Alert>
            ) : (
                <div className='filesx-page'>
                    {(closed || open.length > 1) && (
                        <nav ref={row} className='filesx-tabs' aria-label={t('title')}>
                            {open.map((one) => (
                                <Go key={one} destination={toTool(identifier, one, folder && one !== 'versions' ? { folder } : {})} className='filesx-tab' aria-current={one === tab ? 'page' : undefined}>
                                    {t(`tab_${one}`)}
                                </Go>
                            ))}
                        </nav>
                    )}
                    {closed && (
                        <Alert type='info' className='filesx-closed'>
                            {t('closed', { part: t(`tab_${wanted}`) })}
                        </Alert>
                    )}
                    <div key={tab} className={`filesx-${tab} filesx-rise`}>
                        {tab === 'search' && <Search about={data} text={word('text')} folder={folder} />}
                        {tab === 'space' && <Space folder={folder} />}
                        {tab === 'pull' && <Pull folder={folder} />}
                        {tab === 'versions' && <Versions file={clean(word('file'))} />}
                    </div>
                </div>
            )}
        </ServerContentBlock>
    );
}
