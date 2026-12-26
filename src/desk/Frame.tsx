import { useCurrentServerRequired, useServerPermission, type ViewProps } from '@pterodactyl/sdk';
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { useAbout } from '../api';
import { ask, useAsk } from '../ask';
import { Go } from '../Go';
import { useOpen } from '../plans';
import { folderOf } from '../paths';
import { useWords } from '../words';
import { useDesk, useTree } from './desk';
import { toView } from './open';
import { usePlace } from './place';
import Tabs from './Tabs';
import Tree from './Tree';

const Command = lazy(() => import('./Command'));
const Beside = lazy(() => import('./Beside'));
const Dialogs = lazy(() => import('../Dialogs'));

/**
 * Around the pages with files: the folders beside, the open files above, a second file beside the first. Where it is not switched on, or where
 * there is no room, the page inside is exactly the panel's own.
 */
export default function Frame({ folder, file, children }: { folder?: string; file?: string; children: ReactNode }) {
    const { uuid } = useCurrentServerRequired().attributes;
    const { ready } = useWords();
    const { data: about } = useAbout(uuid);
    const reads = useServerPermission('file.read-content');
    const [tree] = useTree();
    const { beside } = useDesk(uuid);
    const asked = useAsk();
    const [wide, setWide] = useState(() => matchMedia('(min-width: 1100px)').matches);
    const on = !!about?.parts.desk && ready;

    useEffect(() => {
        const room = matchMedia('(min-width: 1100px)');
        const look = () => setWide(room.matches);
        room.addEventListener('change', look);
        return () => room.removeEventListener('change', look);
    }, []);
    useEffect(() => {
        if (!on) return;
        const press = (event: KeyboardEvent) => {
            // By the place of the key: on an Arabic keyboard the same key says something else.
            if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.code !== 'KeyP') return;
            event.preventDefault();
            event.stopPropagation();
            ask({ kind: 'go' });
        };
        window.addEventListener('keydown', press, true);
        return () => window.removeEventListener('keydown', press, true);
    }, [on]);
    useEffect(() => () => ask(null), []);

    const two = on && wide && reads && file !== undefined && beside !== null && beside !== file;
    // Always the same elements around the page, so that it is not built anew when our answer comes.
    return (
        <div className='filesx-desk' data-on={on || undefined} data-tree={(on && tree) || undefined} data-two={two || undefined}>
            {on && tree && <Tree key={uuid} about={about} folder={folder} file={file} />}
            <div className='filesx-desk-main'>
                {on && <Tabs about={about} file={file} narrow={!wide} />}
                <div className='filesx-places'>
                    <div className='filesx-main'>{children}</div>
                    {two && (
                        <Suspense fallback={null}>
                            <Beside key={beside} path={beside} main={file} about={about} />
                        </Suspense>
                    )}
                </div>
            </div>
            <Suspense fallback={null}>
                {on && asked?.kind === 'go' && <Command about={about} file={file} folder={folder ?? folderOf(file ?? '')} beside={asked.beside} onClose={() => ask(null)} />}
                {asked && asked.kind !== 'go' && <Dialogs open={asked} onClose={() => ask(null)} />}
            </Suspense>
        </div>
    );
}

/** Around the panel's list of files. */
export function ListPage({ Default, className }: ViewProps<'page.server.files'>) {
    const place = usePlace();
    if (!useOpen('files', useCurrentServerRequired())) return <Default className={className} />;
    return (
        <Frame folder={place}>
            <Default className={className} />
        </Frame>
    );
}

/** Around the panel's editor. A text too large for it does not end in a refusal: its end can be read. */
export function EditorPage({ model, Default, className }: ViewProps<'page.server.files.editor'>) {
    const place = usePlace();
    const { identifier, uuid } = useCurrentServerRequired().attributes;
    const { data: about } = useAbout(uuid);
    const { t, ready } = useWords();
    const open = useOpen('files', useCurrentServerRequired());
    const file = model.file === null ? undefined : place;
    if (!open) return <Default className={className} />;
    return (
        <Frame folder={file === undefined ? place : undefined} file={file}>
            <Default className={className} />
            {model.error !== null && file && ready && about?.parts.tail && (
                <p className='filesx-instead'>
                    <Go destination={toView(identifier, file, 'end')} className='filesx-quiet'>
                        {t('see_end')}
                    </Go>
                </p>
            )}
        </Frame>
    );
}
