import { lazy } from 'react';
import type { Ask } from './ask';

const Rename = lazy(() => import('./RenameMany'));
const Template = lazy(() => import('./Template'));
const Preview = lazy(() => import('./Preview'));
const Large = lazy(() => import('./large/Large'));
const Share = lazy(() => import('./Share'));

/** The dialogs, around the pages with files, so that they outlive the menus they come from. */
export default function Dialogs({ open, onClose }: { open: Ask; onClose: () => void }) {
    if (open.kind === 'rename') return <Rename {...open} onClose={onClose} />;
    if (open.kind === 'template') return <Template {...open} onClose={onClose} />;
    if (open.kind === 'preview') return <Preview {...open} onClose={onClose} />;
    if (open.kind === 'large') return <Large {...open} onClose={onClose} />;
    if (open.kind === 'share') return <Share {...open} onClose={onClose} />;
    return null;
}
