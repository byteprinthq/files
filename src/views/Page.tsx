import { Alert, Spinner, useCurrentServerRequired, usePanelLocation, useServerPermission } from '@pterodactyl/sdk';
import { useEffect } from 'react';
import { toFolder, useAbout } from '../api';
import { openTab } from '../desk/desk';
import Frame from '../desk/Frame';
import { Go } from '../Go';
import { clean } from '../paths';
import { useWords } from '../words';
import View from './View';

/** A file that is no plain text, as a page of its own with the same frame as the editor. */
export default function Page() {
    const { uuid, identifier } = useCurrentServerRequired().attributes;
    const { t, ready } = useWords();
    const { data: about } = useAbout(uuid);
    const search = usePanelLocation().search as Record<string, unknown>;
    const path = clean(typeof search.file === 'string' || typeof search.file === 'number' ? String(search.file) : '');
    const how = search.how === 'end' ? 'end' : undefined;
    const reads = useServerPermission('file.read-content');
    const desk = !!about?.parts.desk;
    useEffect(() => {
        if (desk && path) openTab(uuid, path);
    }, [desk, uuid, path]);
    if (!ready || !about)
        return (
            <div className='filesx-view-wait'>
                <Spinner />
            </div>
        );
    const parts = path.split('/');
    return (
        <Frame file={path || undefined} folder={path ? undefined : ''}>
            <div className='filesx-view'>
                <nav className='filesx-view-way' aria-label={t('folders')} dir='ltr'>
                    <Go destination={toFolder(identifier, '')} className='filesx-quiet'>
                        /
                    </Go>
                    {parts.slice(0, -1).map((name, i) => (
                        <Go key={i} destination={toFolder(identifier, parts.slice(0, i + 1).join('/'))} className='filesx-quiet'>
                            <bdi>{name}</bdi>/
                        </Go>
                    ))}
                    <bdi className='filesx-view-name'>{parts.at(-1)}</bdi>
                </nav>
                {!path || !reads ? <Alert type='info'>{t(path ? 'view_gone' : 'no_view')}</Alert> : <View key={`${path} ${how}`} path={path} about={about} how={how} />}
            </div>
        </Frame>
    );
}
