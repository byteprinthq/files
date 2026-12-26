import './styles.css';
import { definePterodactylExtension, useCurrentServerRequired } from '@pterodactyl/sdk';
import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { useOpen } from './plans';

type Here = typeof import('./here');
const here = () => import('./here');
/** This file is loaded with every page of the panel, so it holds nothing but the way to the rest. */
const later = <Name extends keyof Here>(name: Name, meanwhile: ReactNode = null) => {
    const Part = lazy(async () => ({ default: (await here())[name] as ComponentType<object> }));
    return function Later(props: object) {
        return (
            <Suspense fallback={meanwhile}>
                <Part {...props} />
            </Suspense>
        );
    } as Here[Name];
};

/** A part drawn into the panel's own file manager: nothing where the extension is closed for the server. */
const whenOpen = <P extends object>(Part: ComponentType<P>) =>
    function Open(props: P) {
        return useOpen('files', useCurrentServerRequired()) ? <Part {...props} /> : null;
    };

export default definePterodactylExtension({
    setup({ screens, slots, views }) {
        screens.register('main', () => import('./Page'), { visible: ({ server }) => useOpen('files', server) });
        screens.register('view', () => import('./views/Page'), { visible: ({ server }) => useOpen('files', server) });
        views.override('page.server.files', later('ListPage'));
        views.override('page.server.files.editor', later('EditorPage'));
        slots.register('server.files.toolbar', whenOpen(later('Toolbar', <div className='filesx-toolbar filesx-waiting' aria-busy />)));
        slots.register('server.files.rowActions', whenOpen(later('RowAction')));
        slots.register('server.files.selectionActions', whenOpen(later('SelectionAction')));
        views.override('server.files.editor', later('Editor'));
    },
});
