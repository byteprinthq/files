import { Dialog, Icon, toast, useCurrentServerRequired, usePanelNavigate, useServerPermission, type PanelDestination } from '@pterodactyl/sdk';
import { File, type LucideIcon } from 'lucide-react';
import * as signs from './signs';
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { toTool, type About } from '../api';
import { ask } from '../ask';
import { look } from '../look';
import { folderOf, nameOf } from '../paths';
import { useRecent } from '../recent';
import { useWords } from '../words';
import { setBeside, useDesk, useTree } from './desk';
import { seenFiles } from './folders';
import { leave } from './leave';
import { getNow } from './now';
import { useOpenFile } from './open';
import { fits } from './rows';
import { closeFile } from './Tabs';

interface Item {
    key: string;
    icon: LucideIcon;
    title: string;
    place?: string;
    file?: boolean;
    act: () => void | Promise<unknown>;
}
const MOST = 40;

/** Goes to a file by its name, to a line, or does something by its name. */
export default function Command({ about, file, folder, beside = false, onClose }: { about: About; file?: string; folder: string; beside?: boolean; onClose: () => void }) {
    const { uuid, identifier } = useCurrentServerRequired().attributes;
    const { t } = useWords();
    const desk = useDesk(uuid);
    const recent = useRecent(uuid);
    const [tree, setTree] = useTree();
    const navigate = usePanelNavigate();
    const open = useOpenFile(identifier, about);
    const creates = useServerPermission('file.create');
    const id = useId();
    const [typed, setTyped] = useState('');
    const [at, setAt] = useState(0);
    const [far, setFar] = useState<{ text: string; paths: string[]; running: boolean }>({ text: '', paths: [], running: false });
    const list = useRef<HTMLUListElement>(null);
    const wanted = useDeferredValue(typed.trim());
    const line = /^:(\d{1,9})$/.exec(wanted);
    const only = wanted.startsWith('>');
    const words = wanted.replace(/^>\s*/, '');
    const search = only || line ? '' : words.replace(/\s+/g, '');

    // Names nobody has seen yet, from the whole server. Only when the hand rests, and never two at once.
    useEffect(() => {
        if (search.length < 2 || !about.parts.search) return;
        const stop = new AbortController();
        const wait = setTimeout(() => {
            setFar((now) => ({ ...now, text: search, running: true }));
            void look(uuid, { text: words, look_in: 'names', folder: '', only: [], same_case: false, whole_words: false, pattern: false }, stop.signal, (result) =>
                setFar({ text: search, paths: result.files.filter((one) => !one.folder).map((one) => one.path), running: result.running })
            );
        }, 450);
        return () => {
            clearTimeout(wait);
            stop.abort();
        };
    }, [uuid, search, words, about.parts.search]);

    const pick = async (path: string) => {
        if (beside && file && path !== file) setBeside(uuid, path);
        else if (!(await open(path))) toast.error(t('no_view'));
    };
    const go = async (to: PanelDestination) => {
        if (!(await leave())) return;
        await navigate(to);
    };
    const actions: Item[] = beside
        ? []
        : (
              [
                  file && getNow()?.path === file && { key: 'save', icon: signs.Save, title: t('save'), act: () => getNow()?.save() },
                  file && { key: 'close', icon: signs.X, title: t('close_file', { name: nameOf(file) }), act: () => closeFile(file) },
                  file && { key: 'beside', icon: signs.Columns2, title: t(desk.beside ? 'close_beside' : 'open_beside'), act: () => (desk.beside ? setBeside(uuid, null) : ask({ kind: 'go', beside: true })) },
                  { key: 'tree', icon: signs.PanelLeft, title: t(tree ? 'hide_folders' : 'show_folders'), act: () => setTree(!tree) },
                  creates && { key: 'new', icon: signs.FilePlus2, title: t('new_file'), act: () => go({ to: '/server/$id/files/$action', params: { id: identifier, action: 'new' }, hash: `/${folder.split('/').filter(Boolean).map(encodeURIComponent).join('/')}` }) },
                  about.templates.length > 0 && { key: 'template', icon: signs.FilePlus2, title: t('from_template'), act: () => ask({ kind: 'template', folder, there: new Set() }) },
                  about.parts.large && { key: 'large', icon: signs.Upload, title: t('large_send'), act: () => ask({ kind: 'large', folder }) },
                  about.parts.pull && { key: 'pull', icon: signs.Link2, title: t('tab_pull'), act: () => go(toTool(identifier, 'pull', folder ? { folder } : {})) },
                  about.parts.search && { key: 'search', icon: signs.Search, title: words && !only ? t('search_all', { text: words }) : t('tab_search'), act: () => go(toTool(identifier, 'search', words && !only ? { text: words } : {})) },
                  about.parts.space && { key: 'space', icon: signs.HardDrive, title: t('tab_space'), act: () => go(toTool(identifier, 'space', folder ? { folder } : {})) },
                  about.parts.versions && { key: 'versions', icon: signs.History, title: t('tab_versions'), act: () => go(toTool(identifier, 'versions', file ? { file } : {})) },
                  about.parts.share && file && { key: 'share', icon: signs.Share2, title: t('share'), act: () => ask({ kind: 'share', path: file }) },
              ] as (Item | false | undefined | '')[]
          ).filter((one): one is Item => !!one);

    const files = useMemo(() => {
        if (only || line) return [];
        const near = [...new Set([...desk.tabs, ...recent, ...seenFiles(uuid), ...(far.text === search ? far.paths : [])])].filter((path) => !beside || path !== file);
        if (!search) return near.slice(0, 12);
        return near
            .map((path): [string, number] => [path, fits(path, search) + (desk.tabs.includes(path) ? 60 : 0)])
            .filter(([path]) => fits(path, search) > 0)
            .sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)
            .slice(0, MOST)
            .map(([path]) => path);
    }, [only, line, desk.tabs, recent, uuid, far, search, beside, file]);
    const doing = line ? [] : actions.filter((one) => !words || only ? !words || fits(one.title, words.replace(/\s+/g, '')) > 0 : one.key === 'search' || fits(one.title, words) >= 500);
    const items: Item[] = [
        ...(line && getNow()?.toLine ? [{ key: 'line', icon: signs.Hash, title: t('to_line', { line: line[1] }), act: () => void setTimeout(() => getNow()?.toLine?.(Number(line[1])), 250) }] : []),
        ...files.map((path): Item => ({ key: `/${path}`, icon: File, title: nameOf(path), place: folderOf(path), file: true, act: () => pick(path) })),
        ...doing,
    ];
    const index = Math.min(at, items.length - 1);
    const run = (item: Item | undefined) => {
        if (!item) return;
        onClose();
        void item.act();
    };
    const press = (event: KeyboardEvent) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (!items.length) return;
            const next = (index + (event.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length;
            setAt(next);
            list.current?.children[next]?.scrollIntoView({ block: 'nearest' });
        } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.preventDefault();
            run(items[index]);
        }
    };
    return (
        <Dialog open onClose={onClose} title={t(beside ? 'open_beside' : 'go')}>
            <div className='filesx-go'>
                <div className='filesx-find'>
                    <Icon icon={signs.Search} className='filesx-find-sign' aria-hidden />
                    <input
                        type='text'
                        role='combobox'
                        className='filesx-find-text'
                        aria-expanded
                        aria-controls={`${id}-list`}
                        aria-autocomplete='list'
                        aria-activedescendant={items.length ? `${id}-${index}` : undefined}
                        aria-label={t('go_name')}
                        placeholder={t('go_name')}
                        autoFocus
                        autoComplete='off'
                        autoCapitalize='off'
                        spellCheck={false}
                        value={typed}
                        onKeyDown={press}
                        onChange={(event) => {
                            setTyped(event.target.value);
                            setAt(0);
                        }}
                    />
                </div>
                <ul ref={list} id={`${id}-list`} role='listbox' aria-label={t('go')}>
                    {items.map((item, i) => (
                        <li key={item.key} id={`${id}-${i}`} role='option' aria-selected={i === index} onPointerMove={() => i !== index && setAt(i)} onClick={() => run(item)}>
                            <Icon icon={item.icon} aria-hidden />
                            {item.file ? <bdi dir='ltr'>{item.title}</bdi> : <span>{item.title}</span>}
                            {item.file && (
                                <bdi dir='ltr' className='filesx-go-place'>
                                    {item.place || '/'}
                                </bdi>
                            )}
                        </li>
                    ))}
                </ul>
                <p className='filesx-help' role='status'>
                    {far.running && far.text === search && search ? t('go_looking') : !items.length ? t('none') : beside ? '' : t('go_help')}
                </p>
            </div>
        </Dialog>
    );
}
