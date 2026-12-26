import { Button, cn, DropdownMenuItem, http, Icon, toast, useCurrentServerRequired, usePanelNavigate, useServerPermission, type FileManagerSlotData, type FileRowSlotData } from '@pterodactyl/sdk';
import { Clipboard, Eye, FilePlus2, FolderOpen, HardDrive, History, Link2, Search, Share2, Star, Upload } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { address, setFavourites, toFile, toFolder, toTool, useAbout, why, type About } from './api';
import { Go } from './Go';
import { ask } from './ask';
import { seen } from './desk/folders';
import { kindOf } from './desk/kinds';
import { toView, useOpenFile } from './desk/open';
import { setPlace } from './desk/place';
import { clean, isPackedText, isText, join, nameOf, pictureKind } from './paths';
import { useRecent } from './recent';
import { isRunning, useSendings } from './large/send';
import { count } from './when';
import { useWords } from './words';

const names = (files: FileManagerSlotData['files']) => new Set(files.map((file) => file.attributes.name));

export function Toolbar({ data }: { data: FileManagerSlotData }) {
    const { uuid, identifier } = useCurrentServerRequired().attributes;
    const { t, ready } = useWords();
    const { data: about, isPending } = useAbout(uuid);
    const recent = useRecent(uuid);
    const folder = clean(data.directory);

    // The tree beside learns from the list what is in this folder, without asking for it again.
    useEffect(() => setPlace(folder), [folder]);
    useEffect(() => {
        if (data.isFetching) return;
        seen(uuid, folder, data.files.map(({ attributes: one }) => ({ name: one.name, folder: !one.is_file, link: one.is_symlink, size: one.size ?? 0, modified: Date.parse(one.modified_at) / 1000 })));
    }, [uuid, folder, data.files, data.isFetching]);

    // Its place is kept, so that the list does not jump when the words are there.
    if (isPending || (about && !ready)) return <div className='filesx-toolbar filesx-waiting' aria-busy />;
    if (!about) return null;
    const { parts, favourites, templates } = about;
    const here = folder ? { folder } : undefined;
    return (
        <div className='filesx-toolbar'>
            <Find data={data} about={about} folder={folder} />
            <div className='filesx-tools'>
                {parts.helps && folder && <Favourite folder={folder} favourites={favourites} />}
                {templates.length > 0 && (
                    <button type='button' className='filesx-tool filesx-new' onClick={() => ask({ kind: 'template', folder, there: names(data.files) })}>
                        <Icon icon={FilePlus2} aria-hidden />
                        {t('from_template')}
                    </button>
                )}
                {parts.large && <Send uuid={uuid} folder={folder} />}
                {parts.pull && (
                    <Go destination={toTool(identifier, 'pull', here)} className='filesx-tool'>
                        <Icon icon={Link2} aria-hidden />
                        {t('tab_pull')}
                    </Go>
                )}
                {parts.space && (
                    <Go destination={toTool(identifier, 'space', here)} className='filesx-tool'>
                        <Icon icon={HardDrive} aria-hidden />
                        {t('tab_space')}
                    </Go>
                )}
            </div>
            {parts.helps && (favourites.length > 0 || recent.length > 0) && (
                <div className='filesx-shortcuts'>
                    {favourites.length > 0 && (
                        <nav aria-label={t('favourites')}>
                            <span className='filesx-label'>{t('favourites')}</span>
                            {favourites.map((path) => (
                                <Go key={path} destination={toFolder(identifier, path)} title={path} className='filesx-shortcut filesx-favourite' aria-current={path === folder ? 'page' : undefined}>
                                    <bdi dir='ltr'>{nameOf(path)}</bdi>
                                </Go>
                            ))}
                        </nav>
                    )}
                    {recent.length > 0 && (
                        <nav aria-label={t('recent')}>
                            <span className='filesx-label'>{t('recent')}</span>
                            {recent.map((path) => (
                                <Go key={path} destination={toFile(identifier, path)} title={path} className='filesx-shortcut filesx-recent'>
                                    <bdi dir='ltr'>{nameOf(path)}</bdi>
                                </Go>
                            ))}
                        </nav>
                    )}
                </div>
            )}
        </div>
    );
}

/** Says how far a running one is, also when its window is closed. */
function Send({ uuid, folder }: { uuid: string; folder: string }) {
    const { t, locale } = useWords();
    const running = useSendings().find((one) => one.uuid === uuid && isRunning(one));
    return (
        <button type='button' className='filesx-tool filesx-send' onClick={() => ask({ kind: 'large', folder })}>
            <Icon icon={Upload} aria-hidden />
            {running ? t(running.state === 'join' ? 'large_join' : 'large_far', { percent: new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format((running.sent / Math.max(1, running.file.size)) * 100) }) : t('large_send')}
        </button>
    );
}

function Favourite({ folder, favourites }: { folder: string; favourites: string[] }) {
    const { uuid } = useCurrentServerRequired().attributes;
    const { t } = useWords();
    const on = favourites.includes(folder);
    return (
        <button type='button' className='filesx-tool filesx-star' aria-pressed={on} onClick={() => void favourite(uuid, folder, !on)}>
            <Icon icon={Star} aria-hidden />
            {t(on ? 'is_favourite' : 'favourite')}
        </button>
    );
}

async function favourite(uuid: string, folder: string, on: boolean) {
    try {
        const { data } = await http.put<{ favourites: string[] }>(`${address(uuid)}/favourite`, { folder, on });
        setFavourites(uuid, data.favourites);
    } catch (error) {
        toast.error(why(error));
    }
}

const MOST = 12;

/**
 * Finds among everything in the folder, also what the panel leaves out of its list (it shows 250 at most), and leads
 * on to the search over all files.
 */
function Find({ data, about, folder }: { data: FileManagerSlotData; about: About; folder: string }) {
    const { identifier } = useCurrentServerRequired().attributes;
    const { t, locale } = useWords();
    const navigate = usePanelNavigate();
    const id = useId();
    const [text, setText] = useState('');
    const [open, setOpen] = useState(false);
    const [at, setAt] = useState(0);
    const list = useRef<HTMLUListElement>(null);
    const openFile = useOpenFile(identifier, about);
    const wanted = text.trim().toLocaleLowerCase();
    const { hits, found } = useMemo(() => {
        if (!wanted) return { hits: [], found: 0 };
        const all = data.files.filter((file) => file.attributes.name.toLocaleLowerCase().includes(wanted));
        // What begins with it is most likely meant.
        const rank = (name: string) => (name.toLocaleLowerCase().startsWith(wanted) ? 0 : 1);
        return { hits: all.sort((a, b) => rank(a.attributes.name) - rank(b.attributes.name) || a.attributes.name.length - b.attributes.name.length).slice(0, MOST), found: all.length };
    }, [data.files, wanted]);
    const options = hits.length + (about.parts.search && text.trim() ? 1 : 0);
    const shown = open && wanted !== '';

    const go = (index: number) => {
        const hit = hits[index];
        setOpen(false);
        if (!hit) {
            void navigate(toTool(identifier, 'search', { text: text.trim(), ...(folder ? { folder } : {}) }));
            return;
        }
        const path = join(folder, hit.attributes.name);
        if (!hit.attributes.is_file) {
            setText('');
            void navigate(toFolder(identifier, path));
        } else if ((pictureKind(path) || isPackedText(path)) && about.parts.preview) ask({ kind: 'preview', path });
        // Nothing to open: choose it in the list, where all that can be done with it is.
        else void openFile(path, hit.attributes.size ?? 0).then((opened) => opened || data.setSelectedFiles([hit.attributes.name]));
    };
    const press = (event: KeyboardEvent) => {
        if (event.key === 'Escape') {
            if (shown) event.stopPropagation();
            setOpen(false);
        } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && options) {
            event.preventDefault();
            setOpen(true);
            const next = shown ? (at + (event.key === 'ArrowDown' ? 1 : options - 1)) % options : 0;
            setAt(next);
            list.current?.children[next]?.scrollIntoView({ block: 'nearest' });
        } else if (event.key === 'Enter' && shown && options) {
            event.preventDefault();
            go(Math.min(at, options - 1));
        }
    };

    return (
        <div className='filesx-find' onBlur={(event) => event.currentTarget.contains(event.relatedTarget) || setOpen(false)}>
            <Icon icon={Search} className='filesx-find-sign' aria-hidden />
            <input
                type='text'
                role='combobox'
                className='filesx-find-text'
                aria-expanded={shown}
                aria-controls={`${id}-list`}
                aria-autocomplete='list'
                aria-activedescendant={shown && options ? `${id}-${Math.min(at, options - 1)}` : undefined}
                aria-label={t('find_here')}
                placeholder={data.files.length > 250 ? t('find_many', { count: count(data.files.length, locale) }) : t('find_here')}
                autoComplete='off'
                autoCapitalize='off'
                spellCheck={false}
                value={text}
                onFocus={() => setOpen(true)}
                onKeyDown={press}
                onChange={(event) => {
                    setText(event.target.value);
                    setAt(0);
                    setOpen(true);
                }}
            />
            {shown && (
                <div className='filesx-find-menu'>
                    <ul ref={list} id={`${id}-list`} role='listbox' aria-label={t('find_here')}>
                        {hits.map((hit, i) => (
                            <li key={hit.attributes.name} id={`${id}-${i}`} role='option' aria-selected={i === at} onPointerMove={() => setAt(i)} onPointerDown={(event) => event.preventDefault()} onClick={() => go(i)}>
                                <bdi dir='ltr'>
                                    {hit.attributes.name}
                                    {!hit.attributes.is_file && '/'}
                                </bdi>
                            </li>
                        ))}
                        {options > hits.length && (
                            <li id={`${id}-${hits.length}`} role='option' className='filesx-find-all' aria-selected={at === hits.length} onPointerMove={() => setAt(hits.length)} onPointerDown={(event) => event.preventDefault()} onClick={() => go(hits.length)}>
                                {t('find_everywhere', { text: text.trim() })}
                            </li>
                        )}
                    </ul>
                    {(found > hits.length || !found) && (
                        <p className='filesx-find-rest' role='status'>
                            {found ? t('find_rest', { count: count(found - hits.length, locale) }) : t(data.isFetching ? 'find_wait' : 'find_none')}
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}

export function RowAction({ data }: { data: FileRowSlotData }) {
    const { uuid, identifier } = useCurrentServerRequired().attributes;
    const { t, ready } = useWords();
    const { data: about } = useAbout(uuid);
    const { name, is_file } = data.file.attributes;
    const path = join(clean(data.directory), name);

    if (!about || !ready) return null;
    const { parts, favourites } = about;
    const on = favourites.includes(path);
    return (
        <>
            <span hidden ref={letScroll} />
            {parts.open && is_file && !['text', null].includes(kindOf(path)) && (
                <DropdownMenuItem icon={FolderOpen} description={t('open_view_help')} destination={toView(identifier, path)}>
                    {t('open_view')}
                </DropdownMenuItem>
            )}
            {parts.share && is_file && (
                <DropdownMenuItem icon={Share2} description={t('share_menu_help')} onClick={() => ask({ kind: 'share', path })}>
                    {t('share')}
                </DropdownMenuItem>
            )}
            {parts.preview && is_file && (pictureKind(name) || isPackedText(name)) && (
                <DropdownMenuItem icon={Eye} description={t('preview_help')} onClick={() => ask({ kind: 'preview', path })}>
                    {t('preview')}
                </DropdownMenuItem>
            )}
            {parts.versions && is_file && isText(name) && (
                <DropdownMenuItem icon={History} description={t('versions_of')} destination={toTool(identifier, 'versions', { file: path })}>
                    {t('tab_versions')}
                </DropdownMenuItem>
            )}
            {parts.helps && !is_file && (
                <DropdownMenuItem icon={Star} description={t('favourite_help')} onClick={() => void favourite(uuid, path, !on)}>
                    {t(on ? 'no_favourite' : 'favourite')}
                </DropdownMenuItem>
            )}
            {parts.helps && (
                <DropdownMenuItem icon={Clipboard} description={t('copy_path_help')} onClick={() => void copy(`/${path}`, t('copied'), t('not_copied'))}>
                    {t('copy_path')}
                </DropdownMenuItem>
            )}
        </>
    );
}

/**
 * The panel's menu has no greatest height: with the entries of extensions it runs out of the window and the last ones
 * cannot be reached. It knows how much room there is, so it may scroll.
 */
function letScroll(here: HTMLElement | null) {
    const menu = here?.closest<HTMLElement>("[role='menu']");
    if (!menu) return;
    menu.style.maxHeight = 'max(240px, var(--available-height, 100dvh))';
    menu.style.overflowY = 'auto';
    menu.style.overscrollBehavior = 'contain';
}

async function copy(text: string, said: string, failed: string) {
    try {
        await navigator.clipboard.writeText(text);
        toast.success(said, { description: text });
    } catch {
        // Browsers allow it on https only. Then the person can copy it from here.
        toast.error(failed, { description: text });
    }
}

export function SelectionAction({ data }: { data: FileManagerSlotData }) {
    const { uuid } = useCurrentServerRequired().attributes;
    const { t, ready } = useWords();
    const { data: about } = useAbout(uuid);
    const changes = useServerPermission('file.update');
    if (!about?.parts.helps || !ready || !changes || data.selectedFiles.length < 2) return null;
    return (
        <Button color='grey' isSecondary className={cn('filesx-rename')} onClick={() => ask({ kind: 'rename', folder: clean(data.directory), names: [...data.selectedFiles].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })), there: names(data.files) })}>
            {t('rename')}
        </Button>
    );
}
