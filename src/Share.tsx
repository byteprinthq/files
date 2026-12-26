import { Alert, Button, Dialog, http, Input, Label, Select, toast, useCurrentServerRequired } from '@pterodactyl/sdk';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { address, why } from './api';
import { nameOf } from './paths';
import { exactly } from './when';
import { useWords } from './words';

interface Link {
    id: number;
    path: string;
    by: string | null;
    most: number;
    used: number;
    until: string;
}
const HOURS = [1, 24, 72, 168, 720, 2160, 8760];

/** A link to one file for people without an account, and the links that are open. */
export default function Share({ path, onClose }: { path: string; onClose: () => void }) {
    const { uuid } = useCurrentServerRequired().attributes;
    const { t, locale } = useWords();
    const { data, error, refetch } = useQuery({
        queryKey: ['files', uuid, 'shares'],
        queryFn: async () => (await http.get<{ days: number; count: number; shares: Link[] }>(`${address(uuid)}/shares`)).data,
    });
    const [hours, setHours] = useState('24');
    const [most, setMost] = useState('1');
    const [made, setMade] = useState<string | null>(null);
    const [problem, setProblem] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const choices = HOURS.filter((one) => one <= (data?.days ?? 1) * 24);
    const length = (one: number) => {
        const [number, unit] = one < 24 ? [one, 'hour'] : [one / 24, 'day'];
        return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long' }).format(number as number);
    };
    const number = Number(most);
    const bad = !Number.isInteger(number) || number < 1 || number > (data?.count ?? 1);

    const make = async () => {
        setBusy(true);
        setProblem(null);
        try {
            const { data } = await http.post<{ address: string }>(`${address(uuid)}/shares`, { file: path, hours: Number(hours), most: number });
            setMade(data.address);
            void refetch();
        } catch (error) {
            setProblem(why(error));
        } finally {
            setBusy(false);
        }
    };
    const copy = async () => {
        if (!made) return;
        try {
            await navigator.clipboard.writeText(made);
            toast.success(t('share_copied'));
        } catch {
            // Without https a browser gives no clipboard: the text stands there, chosen with a press.
            toast.error(t('share_not_copied'));
        }
    };
    const end = async (one: Link) => {
        try {
            await http.delete(`${address(uuid)}/shares/${one.id}`);
        } catch (error) {
            toast.error(why(error));
        }
        void refetch();
    };

    return (
        <Dialog open onClose={busy ? () => {} : onClose} title={t('share_title', { name: nameOf(path) })}>
            <form
                className='filesx-form filesx-share'
                onSubmit={(event) => {
                    event.preventDefault();
                    if (!bad && !made) void make();
                }}
            >
                {error && <Alert type='danger'>{why(error)}</Alert>}
                {made ? (
                    <div className='filesx-rise'>
                        <Label htmlFor='filesx-link'>{t('share_link')}</Label>
                        <div className='filesx-share-made'>
                            <Input id='filesx-link' dir='ltr' readOnly value={made} aria-describedby='filesx-link-help' onFocus={(event) => event.currentTarget.select()} />
                            <Button type='button' onClick={() => void copy()}>
                                {t('share_copy')}
                            </Button>
                        </div>
                        <p id='filesx-link-help' className='filesx-help'>
                            {t('share_once')}
                        </p>
                    </div>
                ) : (
                    <>
                        <p className='filesx-help'>{t('share_help')}</p>
                        <div className='filesx-share-how'>
                            <div>
                                <Label htmlFor='filesx-hours'>{t('share_hours')}</Label>
                                <Select id='filesx-hours' value={hours} onChange={(value: string | number) => setHours(String(value))} options={choices.map((one) => ({ value: String(one), label: length(one) }))} />
                            </div>
                            <div>
                                <Label htmlFor='filesx-most'>{t('share_most')}</Label>
                                <Input id='filesx-most' type='number' inputMode='numeric' min={1} max={data?.count} value={most} aria-invalid={data ? bad : undefined} onChange={(event) => setMost(event.target.value)} />
                            </div>
                        </div>
                    </>
                )}
                {problem && <Alert type='danger'>{problem}</Alert>}
                {data && data.shares.length > 0 && (
                    <section aria-label={t('share_open')}>
                        <h3 className='filesx-heading'>{t('share_open')}</h3>
                        <ul className='filesx-sendings'>
                            {data.shares.map((one) => (
                                <li key={one.id} className='filesx-share-one'>
                                    <div>
                                        <p className='filesx-sending-name'>
                                            <bdi dir='ltr'>{one.path}</bdi>
                                        </p>
                                        <p className='filesx-soft'>{t('share_about', { used: one.used, most: one.most, until: exactly(one.until, locale), by: one.by ?? '' })}</p>
                                    </div>
                                    <Button type='button' size='small' color='grey' isSecondary onClick={() => void end(one)}>
                                        {t('share_end')}
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
                <div className='filesx-actions'>
                    <Button type='button' color='grey' isSecondary disabled={busy} onClick={onClose}>
                        {t(made ? 'close' : 'cancel')}
                    </Button>
                    {!made && (
                        <Button type='submit' isLoading={busy} disabled={!data || bad}>
                            {t('share_make')}
                        </Button>
                    )}
                </div>
            </form>
        </Dialog>
    );
}
