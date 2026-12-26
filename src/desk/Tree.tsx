import { Button, Icon, Spinner, useCurrentServerRequired, usePanelNavigate } from '@pterodactyl/sdk';
import { ChevronRight, File, Folder, FolderOpen, RefreshCw } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { toFolder, type About } from '../api';
import { folderOf } from '../paths';
import { useWords } from '../words';
import { chosen, useDesk } from './desk';
import { ask, foldersOf, keepTop, reveal, toggle, useRows } from './folders';
import { leave } from './leave';
import { useOpenFile } from './open';
import { shownRows, type Row } from './rows';

/** The height of a line: more of it for a finger. */
const LINE = matchMedia('(pointer: coarse), (max-width: 767px)').matches ? 40 : 32;

/** Every folder of the server, opened where somebody opens it. `folder`: the list beside it shows this one. `file`: the one that is open. */
export default function Tree({ about, folder, file }: { about: About; folder?: string; file?: string }) {
    const { uuid, identifier } = useCurrentServerRequired().attributes;
    const { t } = useWords();
    const { rows, folders } = useRows(uuid);
    const { changed } = useDesk(uuid);
    const navigate = usePanelNavigate();
    const open = useOpenFile(identifier, about);
    const box = useRef<HTMLDivElement>(null);
    const [top, setTop] = useState(() => foldersOf(uuid).top);
    const [height, setHeight] = useState(480);
    const [at, setAt] = useState<string | null>(null);
    const here = file ?? folder ?? '';
    const way = file === undefined ? (folder ?? '') : folderOf(file);

    useEffect(() => reveal(uuid, way), [uuid, way]);
    useLayoutEffect(() => {
        const element = box.current;
        if (!element) return;
        element.scrollTop = foldersOf(uuid).top;
        const watch = new ResizeObserver(([one]) => setHeight(one.contentRect.height));
        watch.observe(element);
        return () => watch.disconnect();
    }, [uuid]);
    const bring = (index: number) => {
        const element = box.current;
        if (!element || index < 0) return;
        const place = index * LINE;
        if (place < element.scrollTop) element.scrollTop = place;
        else if (place + LINE > element.scrollTop + height) element.scrollTop = place + LINE - height;
    };
    // What is open is brought into sight once its line is there, and never again while somebody scrolls.
    const brought = useRef('');
    useEffect(() => {
        const index = here && brought.current !== here ? rows.findIndex((one) => one.path === here) : -1;
        if (index < 0) return;
        brought.current = here;
        bring(index);
    });

    const act = async (row: Row) => {
        setAt(row.path);
        if (row.rest) return;
        if (row.wrong) return void ask(uuid, [row.path.slice(0, -1)], true);
        if (!row.folder) {
            const size = foldersOf(uuid).lists.get(folderOf(row.path))?.find((one) => one.name === row.name)?.size;
            if (await open(row.path, size)) return chosen();
            // Nothing opens it: its folder is where all that can be done with it is.
            if (!(await leave())) return;
            await navigate(toFolder(identifier, folderOf(row.path)));
        } else if (folder === undefined) toggle(uuid, row.path);
        else {
            if (row.path === folder) toggle(uuid, row.path);
            else {
                toggle(uuid, row.path, true);
                await navigate(toFolder(identifier, row.path));
            }
        }
    };
    const focus = Math.max(0, rows.findIndex((one) => one.path === (at ?? here)));
    const press = (event: KeyboardEvent) => {
        const row = rows[focus];
        const go = (index: number) => {
            const next = rows[Math.max(0, Math.min(rows.length - 1, index))];
            if (!next) return;
            setAt(next.path);
            bring(rows.indexOf(next));
        };
        const rtl = getDirection();
        const into = rtl ? 'ArrowLeft' : 'ArrowRight';
        const out = rtl ? 'ArrowRight' : 'ArrowLeft';
        if (event.ctrlKey || event.metaKey || event.altKey || !row) return;
        if (event.key === 'ArrowDown') go(focus + 1);
        else if (event.key === 'ArrowUp') go(focus - 1);
        else if (event.key === 'Home') go(0);
        else if (event.key === 'End') go(rows.length - 1);
        else if (event.key === into && row.folder) row.open ? go(focus + 1) : toggle(uuid, row.path, true);
        else if (event.key === out) row.open ? toggle(uuid, row.path, false) : go(rows.findIndex((one) => one.path === folderOf(row.path)));
        else if (event.key === 'Enter' || event.key === ' ') void act(row);
        else if (event.key.length === 1) {
            const letter = event.key.toLocaleLowerCase();
            const next = [...rows.slice(focus + 1), ...rows.slice(0, focus + 1)].find((one) => one.name.toLocaleLowerCase().startsWith(letter));
            if (next) go(rows.indexOf(next));
        } else return;
        event.preventDefault();
    };
    // The focus follows the marked line, also when that one was not drawn a moment ago.
    useEffect(() => {
        if (at !== null && box.current?.contains(document.activeElement)) box.current.querySelector<HTMLElement>("[tabindex='0']")?.focus({ preventScroll: true });
    }, [at, top]);

    const [from, to] = shownRows(top, height, LINE, rows.length);
    const trouble = folders.wrong.get('') ?? folders.wrong.get(way);
    const drawn = rows.slice(from, to);
    // One line can always be reached with the keyboard.
    const reach = drawn.some((one) => one === rows[focus]) ? rows[focus]?.path : drawn[0]?.path;
    return (
        <nav className='filesx-branches' aria-label={t('folders')}>
            <header>
                <button type='button' className='filesx-branches-root' aria-current={here === '' ? 'page' : undefined} onClick={() => void leave().then((may) => (may ? navigate(toFolder(identifier, '')) : undefined))}>
                    {t('root')}
                </button>
                <button type='button' className='filesx-plain' aria-label={t('look_again')} title={t('look_again')} disabled={folders.asking.size > 0} onClick={() => void ask(uuid, [...folders.lists.keys()].slice(0, 40), true)}>
                    <Icon icon={RefreshCw} className='filesx:size-4' data-turning={folders.asking.size > 0 || undefined} aria-hidden />
                </button>
            </header>
            {trouble && (
                <div className='filesx-branches-wrong'>
                    <p>{trouble}</p>
                    <Button color='grey' isSecondary onClick={() => void ask(uuid, ['', way], true)}>
                        {t('again')}
                    </Button>
                </div>
            )}
            <div
                ref={box}
                className='filesx-branches-list'
                role='tree'
                aria-label={t('folders')}
                onKeyDown={press}
                onScroll={(event) => {
                    keepTop(uuid, event.currentTarget.scrollTop);
                    setTop(event.currentTarget.scrollTop);
                }}
            >
                {!folders.lists.has('') && !trouble ? (
                    <div className='filesx:flex filesx:justify-center filesx:py-8'>
                        <Spinner />
                    </div>
                ) : (
                    <div style={{ height: rows.length * LINE, position: 'relative' }}>
                        {drawn.map((row, i) => (
                            <div
                                key={row.path}
                                role='treeitem'
                                aria-level={row.depth + 1}
                                aria-expanded={row.folder ? row.open : undefined}
                                aria-selected={row.path === here}
                                aria-setsize={rows.length}
                                aria-posinset={from + i + 1}
                                tabIndex={row.path === reach ? 0 : -1}
                                className='filesx-branch'
                                data-folder={row.folder || undefined}
                                title={row.wrong ? folders.wrong.get(row.path.slice(0, -1)) : row.rest ? undefined : `/${row.path}`}
                                style={{ top: (from + i) * LINE, height: LINE, paddingInlineStart: 6 + Math.min(row.depth, 12) * 14 }}
                                onClick={() => void act(row)}
                            >
                                {row.folder ? (
                                    <span
                                        className='filesx-branch-turn'
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            setAt(row.path);
                                            toggle(uuid, row.path);
                                        }}
                                    >
                                        <Icon icon={ChevronRight} data-open={row.open || undefined} aria-hidden />
                                    </span>
                                ) : (
                                    <span className='filesx-branch-turn' />
                                )}
                                {row.wrong ? (
                                    <span className='filesx-soft'>{t(folders.asking.has(row.path.slice(0, -1)) ? 'folder_asked' : 'folder_failed')}</span>
                                ) : row.rest ? (
                                    <span className='filesx-soft'>{t('rest_not_listed')}</span>
                                ) : (
                                    <>
                                        <Icon icon={row.folder ? (row.open ? FolderOpen : Folder) : File} className='filesx-branch-sign' aria-hidden />
                                        <bdi dir='ltr'>{row.name}</bdi>
                                        {changed.includes(row.path) && <span className='filesx-dot filesx-unsaved' role='img' aria-label={t('not_saved')} />}
                                        {row.open && folders.asking.has(row.path) && <span className='filesx-branch-wait' aria-hidden />}
                                    </>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </nav>
    );
}

export const getDirection = () => document.documentElement.dir === 'rtl';
