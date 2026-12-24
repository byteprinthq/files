import { Button, Dialog, Input, Label, useCurrentServerRequired, usePanelNavigate, useWriteServerFile } from '@pterodactyl/sdk';
import { useState } from 'react';
import { toFile, useAbout } from './api';
import { join } from './paths';
import { useWords } from './words';

export default function Template({ folder, there, onClose }: { folder: string; there: ReadonlySet<string>; onClose: () => void }) {
    const { uuid, identifier } = useCurrentServerRequired().attributes;
    const { t } = useWords();
    const { data } = useAbout(uuid);
    const navigate = usePanelNavigate();
    const { mutateAsync } = useWriteServerFile(uuid);
    const templates = data?.templates ?? [];
    const [picked, setPicked] = useState(0);
    const [own, setOwn] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const one = templates[picked];
    const name = (own ?? one?.name ?? '').trim();
    const taken = there.has(name);
    const bad = /[/\0-\x1f]/.test(name) || name === '.' || name === '..';

    const go = async () => {
        setBusy(true);
        const path = join(folder, name);
        try {
            await mutateAsync({ file: `/${path}`, content: one.text });
            onClose();
            void navigate(toFile(identifier, path));
        } catch {
            // The panel has said why.
            setBusy(false);
        }
    };
    if (!one) return null;
    return (
        <Dialog open onClose={busy ? () => {} : onClose} title={t('from_template')}>
            <form
                className='filesx-form filesx-templating'
                onSubmit={(event) => {
                    event.preventDefault();
                    if (name && !taken && !bad) void go();
                }}
            >
                <ul className='filesx-picks filesx-templates' aria-label={t('from_template')}>
                    {templates.map((template, i) => (
                        <li key={template.name}>
                            <button
                                type='button'
                                className='filesx-pick'
                                aria-pressed={i === picked}
                                onClick={() => {
                                    setPicked(i);
                                    setOwn(null);
                                }}
                            >
                                <bdi dir='ltr'>{template.name}</bdi>
                            </button>
                        </li>
                    ))}
                </ul>
                <pre key={picked} className='filesx-plain-text filesx-rise' dir='ltr' tabIndex={0}>
                    {one.text || t('empty_file')}
                </pre>
                <div>
                    <Label htmlFor='filesx-t-name'>{t('name')}</Label>
                    <Input id='filesx-t-name' dir='ltr' value={own ?? one.name} maxLength={255} autoCapitalize='off' spellCheck={false} aria-invalid={taken || bad} aria-describedby='filesx-t-wrong' onChange={(event) => setOwn(event.target.value)} />
                    <p id='filesx-t-wrong' className='filesx-wrong' role='status'>
                        {taken ? t('wrong_taken') : bad ? t('wrong_sign') : ''}
                    </p>
                </div>
                <div className='filesx-actions'>
                    <Button type='button' color='grey' isSecondary disabled={busy} onClick={onClose}>
                        {t('cancel')}
                    </Button>
                    <Button type='submit' isLoading={busy} disabled={!name || taken || bad}>
                        {t('create')}
                    </Button>
                </div>
            </form>
        </Dialog>
    );
}
