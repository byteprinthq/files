import { Alert } from '@pterodactyl/sdk';
import { useEffect, useState } from 'react';
import { mediaKind } from '../desk/kinds';
import { nameOf, pictureKind } from '../paths';
import { bytes as sized, count } from '../when';
import { useWords } from '../words';

/** An address for bytes that are here already, only as long as they are shown. The kind is ours: what the file says about itself does not count. */
export function useAddress(bytes: Uint8Array, type: string) {
    const [url, setUrl] = useState<string>();
    useEffect(() => {
        const next = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
        setUrl(next);
        return () => URL.revokeObjectURL(next);
    }, [bytes, type]);
    return url;
}
interface Props {
    path: string;
    bytes: Uint8Array;
}

/** Only ever inside an <img>: a drawing (SVG) can run nothing and load nothing there. */
export function Picture({ path, bytes }: Props) {
    const { t, locale } = useWords();
    const url = useAddress(bytes, pictureKind(path) ?? 'image/png');
    const [size, setSize] = useState<[number, number] | null>(null);
    const [broken, setBroken] = useState(false);
    const [real, setReal] = useState(false);
    if (broken) return <Alert type='warning'>{t('no_picture')}</Alert>;
    const small = size !== null && size[0] <= 64 && size[1] <= 64;
    return (
        <figure className='filesx-media' data-real={real || undefined}>
            <button type='button' className='filesx-media-box' aria-pressed={real} aria-label={t(real ? 'picture_fit' : 'picture_real')} onClick={() => setReal(!real)}>
                {url && <img src={url} alt={nameOf(path)} data-small={small || undefined} onLoad={({ currentTarget }) => setSize([currentTarget.naturalWidth, currentTarget.naturalHeight])} onError={() => setBroken(true)} />}
            </button>
            <figcaption className='filesx-help filesx:tabular-nums'>
                {size && size[0] > 0 ? t('picture', { width: count(size[0], locale), height: count(size[1], locale), size: sized(bytes.length) }) : sized(bytes.length)}
            </figcaption>
        </figure>
    );
}

export function Sound({ path, bytes }: Props) {
    return <Player path={path} bytes={bytes} as='audio' />;
}
export function Video({ path, bytes }: Props) {
    return <Player path={path} bytes={bytes} as='video' />;
}
function Player({ path, bytes, as: Part }: Props & { as: 'audio' | 'video' }) {
    const { t } = useWords();
    const url = useAddress(bytes, mediaKind(path) ?? 'application/octet-stream');
    const [broken, setBroken] = useState(false);
    if (broken) return <Alert type='warning'>{t('no_media')}</Alert>;
    return (
        <figure className='filesx-media' dir='ltr'>
            {url && <Part src={url} controls preload='metadata' playsInline aria-label={nameOf(path)} onError={() => setBroken(true)} />}
            <figcaption className='filesx-help'>{sized(bytes.length)}</figcaption>
        </figure>
    );
}

/**
 * The browser's own reader for PDF, which keeps what is in a file away from pages. It gets the bytes only when they begin like a PDF
 * and only under that kind, so nothing in them is ever taken for a page.
 */
export function Pdf({ path, bytes }: Props) {
    const { t } = useWords();
    const url = useAddress(bytes, 'application/pdf');
    // Phones mostly have none; then there is only the way to their own app.
    const shows = navigator.pdfViewerEnabled !== false;
    return (
        <div className='filesx-pdf'>
            {url && shows && <iframe src={url} title={nameOf(path)} referrerPolicy='no-referrer' />}
            {!shows && <Alert type='info'>{t('no_pdf')}</Alert>}
            {url && (
                <a href={url} download={nameOf(path)} className='filesx-quiet'>
                    {t('download')}
                </a>
            )}
        </div>
    );
}
