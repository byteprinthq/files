import { PanelLink } from '@pterodactyl/sdk';
import type { ComponentProps } from 'react';

/**
 * A link that is "the current page" only when all of the address fits. By itself the panel looks at the path alone, and
 * the parts of this page, like the folders of the file manager, differ in what comes after it.
 */
export function Go(props: ComponentProps<typeof PanelLink>) {
    const all = { activeOptions: { exact: true, includeSearch: true, includeHash: true } };
    return <PanelLink {...all} {...props} />;
}
