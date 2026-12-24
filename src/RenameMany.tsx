import { Button, Checkbox, Dialog, Input, invalidateServerData, Label, NumberInput, Select, useCurrentServerRequired, useRenameServerFiles } from '@pterodactyl/sdk';
import { useMemo, useState } from 'react';
import { plan, type Change, type Way } from './names';
import { count } from './when';
import { useWords } from './words';

export default function Rename({ folder, names, there, onClose }: { folder: string; names: readonly string[]; there: ReadonlySet<string>; onClose: () => void }) {
    const { uuid } = useCurrentServerRequired().attributes;
    const { t, locale } = useWords();
    const { mutateAsync } = useRenameServerFiles(uuid);
    const [busy, setBusy] = useState(false);
    const [way, setWay] = useState<Way>({ find: '', replace: '', pattern: false, before: '', after: '', letters: 'keep', number: null });
    const set = (change: Partial<Way>) => setWay((before) => ({ ...before, ...change }));
    const changes = useMemo<Change[] | null>(() => {
        try {
            return plan(
                names.filter((name) => there.has(name)),
                way,
                there,
            );
        } catch {
            return null;
        }
    }, [names, way, there]);
    const real = changes?.filter((one) => one.from !== one.to) ?? [];
    const wrong = changes?.filter((one) => one.wrong).length ?? 0;

    const go = async () => {
        setBusy(true);
        try {
            await mutateAsync({ directory: `/${folder}`, files: real.map(({ from, to }) => ({ from, to })) });
            onClose();
        } catch {
            // The panel has said why. Some may have their new names already: the list tells, and only the others stay here.
            await invalidateServerData(uuid, ['files']);
            setBusy(false);
        }
    };
    return (
        <Dialog open onClose={busy ? () => {} : onClose} title={t('rename_title', { count: count(names.length, locale) })}>
            <form
                className='filesx-form filesx-renaming'
                onSubmit={(event) => {
                    event.preventDefault();
                    if (real.length && !wrong) void go();
                }}
            >
                <div className='filesx:grid filesx:gap-3 filesx:sm:grid-cols-2'>
                    <div>
                        <Label htmlFor='filesx-r-find'>{t('rename_find')}</Label>
                        <Input id='filesx-r-find' dir='ltr' value={way.find} autoFocus autoCapitalize='off' spellCheck={false} onChange={(event) => set({ find: event.target.value })} />
                    </div>
                    <div>
                        <Label htmlFor='filesx-r-replace'>{t('rename_replace')}</Label>
                        <Input id='filesx-r-replace' dir='ltr' value={way.replace} autoCapitalize='off' spellCheck={false} onChange={(event) => set({ replace: event.target.value })} />
                    </div>
                    <div>
                        <Label htmlFor='filesx-r-before'>{t('rename_before')}</Label>
                        <Input id='filesx-r-before' dir='ltr' value={way.before} autoCapitalize='off' spellCheck={false} onChange={(event) => set({ before: event.target.value })} />
                    </div>
                    <div>
                        <Label htmlFor='filesx-r-after'>{t('rename_after')}</Label>
                        <Input id='filesx-r-after' dir='ltr' value={way.after} autoCapitalize='off' spellCheck={false} onChange={(event) => set({ after: event.target.value })} />
                    </div>
                    <div>
                        <Label htmlFor='filesx-r-letters'>{t('rename_letters')}</Label>
                        <Select id='filesx-r-letters' value={way.letters} onChange={(value) => set({ letters: value as Way['letters'] })} options={(['keep', 'small', 'large'] as const).map((value) => ({ value, label: t(`letters_${value}`) }))} />
                    </div>
                    {way.number !== null && (
                        <div className='filesx-rise'>
                            <Label htmlFor='filesx-r-number'>{t('rename_from')}</Label>
                            <NumberInput id='filesx-r-number' min={0} max={1_000_000} value={way.number} onValueChange={(value) => set({ number: Math.max(0, Math.trunc(value ?? 0)) })} />
                        </div>
                    )}
                </div>
                <div className='filesx:flex filesx:flex-wrap filesx:gap-x-6'>
                    <label className='filesx-check'>
                        <Checkbox checked={way.pattern} onChange={(pattern) => set({ pattern })} />
                        {t('pattern')}
                    </label>
                    <label className='filesx-check'>
                        <Checkbox checked={way.number !== null} onChange={(on) => set({ number: on ? 1 : null })} />
                        {t('rename_number')}
                    </label>
                </div>
                <div className='filesx-preview-names' tabIndex={0} role='group' aria-label={t('rename_preview')}>
                    {changes === null ? (
                        <p className='filesx-wrong'>{t('bad_pattern')}</p>
                    ) : (
                        <ul dir='ltr'>
                            {changes.map((one) => (
                                <li key={one.from} data-same={one.from === one.to || undefined} data-wrong={one.wrong || undefined}>
                                    <bdi>{one.from}</bdi>
                                    <bdi>{one.from === one.to && !one.wrong ? t('stays') : one.to || '""'}</bdi>
                                    {one.wrong && <span className='filesx-wrong'>{t(`wrong_${one.wrong}`)}</span>}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
                <div className='filesx-actions'>
                    <Button type='button' color='grey' isSecondary disabled={busy} onClick={onClose}>
                        {t('cancel')}
                    </Button>
                    <Button type='submit' isLoading={busy} disabled={!real.length || wrong > 0}>
                        {t('rename_go', { count: count(real.length, locale) })}
                    </Button>
                </div>
            </form>
        </Dialog>
    );
}
