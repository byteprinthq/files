import { Alert, Button, Dialog, http, ProgressBar, toast, useCurrentServerRequired } from '@pterodactyl/sdk';
import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { address, why } from '../api';
import { folderOf, nameOf } from '../paths';
import { bytes, when } from '../when';
import { useWords } from '../words';
import { drop, goOn, isRunning, pause, send, useSendings, type Known, type Sending } from './send';

/** Sends large files in pieces. It goes on when this window is closed, and after a break. */
export default function Large({ folder, onClose }: { folder: string; onClose: () => void }) {
    const { uuid } = useCurrentServerRequired().attributes;
    const { t, locale } = useWords();
    const sendings = useSendings().filter((one) => one.uuid === uuid);
    const { data, error, refetch } = useQuery({
        queryKey: ['files', uuid, 'large'],
        queryFn: async () => (await http.get<{ most: number; uploads: Known[] }>(`${address(uuid)}/large`)).data,
    });
    const picker = useRef<HTMLInputElement>(null);
    const [wanted, setWanted] = useState<Known | null>(null);
    const [wrong, setWrong] = useState(false);
    // Broken off in another window or before a reload. The browser gives a file only to a page where somebody chose it.
    const left = (data?.uploads ?? []).filter((one) => !sendings.some((other) => other.id === one.id));

    const pick = (known: Known | null) => {
        setWanted(known);
        setWrong(false);
        if (!picker.current) return;
        picker.current.multiple = !known;
        picker.current.value = '';
        picker.current.click();
    };
    const picked = (files: File[]) => {
        if (!files.length) return;
        if (!wanted) return send(uuid, folder, files);
        if (files[0].size !== wanted.size || files[0].name !== nameOf(wanted.path)) return setWrong(true);
        send(uuid, folderOf(wanted.path), files);
    };
    const remove = async (one: Known) => {
        try {
            await http.delete(`${address(uuid)}/large/${one.id}`);
        } catch (error) {
            toast.error(why(error));
        }
        void refetch();
    };

    return (
        <Dialog open onClose={onClose} title={t('large_send')}>
            <div className='filesx-form filesx-large'>
                <p className='filesx-help'>
                    {t('large_help')} {data && t('large_most', { size: bytes(data.most) })}
                </p>
                {error && <Alert type='danger'>{why(error)}</Alert>}
                <input ref={picker} type='file' hidden onChange={(event) => picked([...(event.target.files ?? [])])} />
                {sendings.length > 0 && (
                    <ul className='filesx-sendings' aria-label={t('large_now')}>
                        {sendings.map((one) => (
                            <Row key={one.key} one={one} />
                        ))}
                    </ul>
                )}
                {left.length > 0 && (
                    <section aria-label={t('large_left')}>
                        <h3 className='filesx-heading'>{t('large_left')}</h3>
                        <p className='filesx-help'>{t('large_left_help')}</p>
                        <ul className='filesx-sendings'>
                            {left.map((one) => (
                                <li key={one.id}>
                                    <p className='filesx-sending-name'>
                                        <bdi dir='ltr'>{one.path}</bdi>
                                    </p>
                                    <p className='filesx-soft'>
                                        {one.state === 'joining' ? t('large_join') : t('large_arrived', { got: bytes(Math.min(one.size, one.arrived * one.piece)), size: bytes(one.size), when: when(one.at, locale) })}
                                    </p>
                                    {one.problem && <p className='filesx-wrong'>{one.problem}</p>}
                                    {wrong && wanted?.id === one.id && (
                                        <p className='filesx-wrong' role='alert'>
                                            {t('large_other')}
                                        </p>
                                    )}
                                    {one.state !== 'joining' && (
                                        <div className='filesx-acts'>
                                            <Button size='small' color='grey' isSecondary onClick={() => void remove(one)}>
                                                {t('large_drop')}
                                            </Button>
                                            <Button size='small' onClick={() => pick(one)}>
                                                {t('large_choose_again')}
                                            </Button>
                                        </div>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
                <div className='filesx-actions'>
                    <Button type='button' color='grey' isSecondary onClick={onClose}>
                        {t('close')}
                    </Button>
                    <Button type='button' disabled={!data} onClick={() => pick(null)}>
                        {t('large_choose')}
                    </Button>
                </div>
            </div>
        </Dialog>
    );
}

function Row({ one }: { one: Sending }) {
    const { t, locale } = useWords();
    const { key, file, state } = one;
    const percent = file.size ? (one.sent / file.size) * 100 : 0;
    const said = state === 'failed' ? (one.problem === 'gone' || one.problem === 'lost' ? t(`large_${one.problem}`) : one.problem) : null;
    return (
        <li data-state={state}>
            <p className='filesx-sending-name'>
                <bdi dir='ltr'>{one.folder ? `${one.folder}/${file.name}` : file.name}</bdi>
            </p>
            <p className='filesx-soft filesx:tabular-nums' role='status'>
                {t(`large_is_${state}`, { got: bytes(one.sent), size: bytes(file.size), percent: new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(percent) })}
            </p>
            {(isRunning(one) || state === 'pause') && <ProgressBar value={percent} tone='accent' label={file.name} className='filesx:mt-2' />}
            {said && <p className='filesx-wrong'>{said}</p>}
            {state !== 'join' && (
                <div className='filesx-acts'>
                    <Button size='small' color='grey' isSecondary onClick={() => void drop(key).catch((error) => toast.error(why(error)))}>
                        {t(state === 'done' ? 'off_list' : 'large_drop')}
                    </Button>
                    {(state === 'send' || state === 'wait' || state === 'check') && (
                        <Button size='small' color='grey' isSecondary onClick={() => pause(key)}>
                            {t('large_pause')}
                        </Button>
                    )}
                    {(state === 'pause' || state === 'failed') && (
                        <Button size='small' onClick={() => goOn(key)}>
                            {t('large_go_on')}
                        </Button>
                    )}
                    {state === 'ask' && (
                        <Button size='small' onClick={() => goOn(key, true)}>
                            {t('large_replace')}
                        </Button>
                    )}
                </div>
            )}
        </li>
    );
}
