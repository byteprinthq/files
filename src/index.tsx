import './styles.css';
import { definePterodactylExtension, useCurrentServerRequired } from '@pterodactyl/sdk';
import type { ComponentType } from 'react';
import { useOpen } from './plans';
import Editor from './Editor';
import { Above, RowAction, SelectionAction, Toolbar } from './Manager';

/** A part drawn into the panel's own file manager: nothing where the extension is closed for the server. */
const whenOpen = <P extends object>(Part: ComponentType<P>) =>
    function Open(props: P) {
        return useOpen('files', useCurrentServerRequired()) ? <Part {...props} /> : null;
    };

export default definePterodactylExtension({
    setup({ screens, slots, views }) {
        screens.register('main', () => import('./Page'), { visible: ({ server }) => useOpen('files', server) });
        slots.register('server.files.before', whenOpen(Above));
        slots.register('server.files.toolbar', whenOpen(Toolbar));
        slots.register('server.files.rowActions', whenOpen(RowAction));
        slots.register('server.files.selectionActions', whenOpen(SelectionAction));
        views.override('server.files.editor', Editor);
    },
});
