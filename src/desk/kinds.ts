import { isText, nameOf, pictureKind } from '../paths.ts';

/** What opens a file: the panel's editor (`text`), or one of our views. `other`: nobody knows before its first bytes are seen. */
export type Kind = 'text' | 'picture' | 'sound' | 'video' | 'pdf' | 'archive' | 'nbt' | 'sqlite' | 'packed' | 'other';

const ends = (...all: string[]) => new RegExp(`\\.(${all.join('|')})$`, 'i');
const kinds: [Kind, RegExp][] = [
    ['archive', ends('zip', 'jar', 'mcpack', 'mcaddon', 'mcworld', 'mctemplate', 'mrpack', 'tar', 'tgz', 'tar\\.gz')],
    ['packed', ends('gz')],
    ['nbt', ends('dat', 'dat_old', 'nbt', 'schem', 'schematic', 'litematic', 'mcstructure')],
    ['sqlite', ends('db', 'sqlite', 'sqlite3', 'db3')],
    ['sound', ends('mp3', 'ogg', 'oga', 'opus', 'wav', 'flac', 'm4a', 'aac')],
    ['video', ends('mp4', 'm4v', 'webm', 'ogv', 'mov')],
    ['pdf', ends('pdf')],
];
/** Files that hold no text and that no view of ours can show either: they are not offered. */
const closed = ends('exe', 'dll', 'so', 'dylib', 'bin', 'class', 'pyc', 'o', 'a', 'lib', 'mca', 'mcr', 'pak', 'rar', '7z', 'xz', 'zst', 'bz2', 'lz4', 'iso', 'img', 'woff2?', 'ttf', 'otf', 'eot', 'psd', 'ldb', 'h2', 'mv\\.db');

export function kindOf(path: string): Kind | null {
    const name = nameOf(path);
    if (pictureKind(name)) return 'picture';
    if (closed.test(name)) return null;
    return kinds.find(([, end]) => end.test(name))?.[0] ?? (isText(name) ? 'text' : 'other');
}

/** Comma, semicolon or tab between the cells. */
export const isTable = (path: string) => /\.(csv|tsv)$/i.test(path);

const media: Record<string, string> = {
    mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', wav: 'audio/wav', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac',
    mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime',
};
export const mediaKind = (path: string) => media[nameOf(path).toLowerCase().split('.').at(-1) ?? ''] ?? null;
