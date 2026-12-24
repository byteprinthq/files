import { Button, Dialog } from '@pterodactyl/sdk';
import type { ReactNode } from 'react';
import { useWords } from './words';

/** A question before something happens. The panel's own one says "Cancel" in English in every language. */
export default function Sure({ open, title, yes, busy, danger = false, onYes, onClose, children }: { open: boolean; title: string; yes: string; busy: boolean; danger?: boolean; onYes: () => void; onClose: () => void; children: ReactNode }) {
    const { t } = useWords();
    return (
        <Dialog open={open} onClose={onClose} title={title} preventExternalClose={busy} hideCloseIcon={busy}>
            <p className='filesx-asked'>{children}</p>
            <Dialog.Footer>
                <div className='filesx-acts'>
                    <Button color='grey' isSecondary disabled={busy} onClick={onClose}>
                        {t('cancel')}
                    </Button>
                    <Button color={danger ? 'red' : 'primary'} isLoading={busy} onClick={onYes}>
                        {yes}
                    </Button>
                </div>
            </Dialog.Footer>
        </Dialog>
    );
}
