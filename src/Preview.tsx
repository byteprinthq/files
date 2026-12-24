import { Alert, Dialog, http, Spinner, useCurrentServerRequired } from '@pterodactyl/sdk';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { address, why } from './api';
import { nameOf, pictureKind } from './paths';
import { bytes, count } from './when';
import { useWords } from './words';

interface Text {
    text: string;
    size: number;
    first: number;
    early: boolean;
}

export default function Preview({ path, onClose }: { path: string; onClose: () => void }) {
    const { uuid } = useCurrentServerRequired().attributes;
    const { t } = useWords();
    const kind = pictureKind(path);
    const { data, error, isPending } = useQuery<Blob | Text>({
        queryKey: ['files', uuid, 'preview', path],
        queryFn: async () => {
            try {
                return (await http.post<Blob | Text>(`${address(uuid)}/preview`, { file: path }, { responseType: kind ? 'blob' : 'json', timeout: 60_000 })).data;
            } catch (error) {
                // A refusal comes as a blob, too.
                const response = (error as { response?: { data?: unknown } }).response;
                if (response?.data instanceof Blob) {
                    try {
                        response.data = JSON.parse(await response.data.text());
                    } catch {
                        response.data = undefined;
                    }
                }
                throw error;
            }
        },
        retry: false,
        gcTime: 0,
        staleTime: 0,
    });
    return (
        <Dialog open onClose={onClose} title={<bdi dir='ltr'>{nameOf(path)}</bdi>}>
            <div className='filesx-preview'>
                {isPending ? (
                    <div className='filesx:flex filesx:justify-center filesx:py-12'>
                        <Spinner />
                    </div>
                ) : error ? (
                    <Alert type='danger'>{why(error)}</Alert>
                ) : data instanceof Blob ? (
                    <Picture blob={data} kind={kind ?? ''} name={nameOf(path)} />
                ) : (
                    <Log log={data} label={t('preview')} />
                )}
            </div>
        </Dialog>
    );
}

function Picture({ blob, kind, name }: { blob: Blob; kind: string; name: string }) {
    const { t, locale } = useWords();
    const [url, setUrl] = useState<string>();
    const [size, setSize] = useState<[number, number] | null>(null);
    const [broken, setBroken] = useState(false);
    useEffect(() => {
        // Only as the picture of an <img>: a drawing cannot run anything there.
        const next = URL.createObjectURL(new Blob([blob], { type: kind }));
        setUrl(next);
        return () => URL.revokeObjectURL(next);
    }, [blob, kind]);
    if (broken) return <Alert type='warning'>{t('no_picture')}</Alert>;
    return (
        <figure>
            {url && <img src={url} alt={name} data-small={size && size[0] <= 64 && size[1] <= 64 ? true : undefined} onLoad={({ currentTarget }) => setSize([currentTarget.naturalWidth, currentTarget.naturalHeight])} onError={() => setBroken(true)} />}
            <figcaption className='filesx-help filesx:tabular-nums'>
                {size && size[0] > 0 ? t('picture', { width: count(size[0], locale), height: count(size[1], locale), size: bytes(blob.size) }) : bytes(blob.size)}
            </figcaption>
        </figure>
    );
}

function Log({ log, label }: { log: Text; label: string }) {
    const { t, locale } = useWords();
    const box = useRef<HTMLPreElement>(null);
    // The end of a log is what people look for.
    useLayoutEffect(() => {
        if (box.current) box.current.scrollTop = box.current.scrollHeight;
    }, []);
    return (
        <>
            <p className='filesx-help'>
                {t('unpacked', { size: bytes(log.size) })} {log.first > 1 && t('only_end', { line: count(log.first, locale) })} {log.early && t('broken_end')}
            </p>
            <pre ref={box} className='filesx-plain-text filesx-log' dir='ltr' tabIndex={0} aria-label={label}>
                {log.text}
            </pre>
        </>
    );
}
