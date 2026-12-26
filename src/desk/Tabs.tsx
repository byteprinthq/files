import { Button, Dialog, Icon, toast, useCurrentServerRequired, usePanelNavigate } from '@pterodactyl/sdk';
import { Columns2, Command as Sign, PanelLeft, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toFolder, why, type About } from '../api';
import { ask } from '../ask';
import { folderOf, nameOf } from '../paths';
import { useWords } from '../words';
import { closeTab, draftOf, dropDraft, mark, setBeside, useDesk, useTree } from './desk';
import { leave } from './leave';
import { getNow } from './now';
import { useOpenFile } from './open';
import { readText, withEnds, write } from './save';

/** Closes a file, and asks first when its text is not saved. The place of the question is here, the wish comes from anywhere. */
let wish: ((path: string) => void) | null = null;
export const closeFile = (path: string) => wish?.(path);

export default function Tabs({ about, file, narrow }: { about: About; file?: string; narrow: boolean }) {
    const { uuid, identifier } = useCurrentServerRequired().attributes;
    const { t } = useWords();
    const { tabs, beside, changed } = useDesk(uuid);
    const [tree, setTree] = useTree();
    const navigate = usePanelNavigate();
    const open = useOpenFile(identifier, about);
    const row = useRef<HTMLDivElement>(null);
    const [closing, setClosing] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        row.current?.querySelector('[data-here]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, [file, tabs.length]);

    const close = async (path: string) => {
        const here = path === file;
        if (here && !(await leave())) return;
        const next = closeTab(uuid, path);
        // The draft that leaving kept goes, too: the question was answered.
        dropDraft(uuid, path);
        if (!here) return;
        if (!next || !(await open(next))) await navigate(toFolder(identifier, folderOf(path)));
    };
    const want = (path: string) => (changed.includes(path) || (path === file && getNow()?.path === path && draftOf(uuid, path)) ? setClosing(path) : void close(path));
    useEffect(() => {
        wish = want;
        return () => {
            if (wish === want) wish = null;
        };
    });
    const besideNow = () => {
        const other = tabs.find((one) => one !== file && !changed.includes(one)) ?? tabs.find((one) => one !== file);
        if (beside) setBeside(uuid, null);
        else if (other) setBeside(uuid, other);
        else ask({ kind: 'go', beside: true });
    };
    const save = async () => {
        if (!closing) return;
        setBusy(true);
        try {
            const now = getNow();
            if (now?.path === closing) {
                if (!(await now.save())) return;
            } else {
                const draft = draftOf(uuid, closing);
                if (draft) {
                    const there = await readText(uuid, closing);
                    if (mark(there) !== draft.base) {
                        // The file is another one now. That is decided with both before one's eyes.
                        toast.error(t('clash_help'));
                        await open(closing);
                        return;
                    }
                    await write(uuid, closing, withEnds(draft.text, there));
                }
            }
            await close(closing);
        } catch (error) {
            toast.error(why(error));
        } finally {
            setBusy(false);
            setClosing(null);
        }
    };

    return (
        <div className='filesx-open'>
            <button type='button' className='filesx-plain' aria-pressed={tree} aria-label={t('folders')} title={t('folders')} onClick={() => setTree(!tree)}>
                <Icon icon={PanelLeft} className='filesx:size-4' aria-hidden />
            </button>
            <div ref={row} className='filesx-open-row' role='group' aria-label={t('open_files')}>
                {tabs.map((path) => {
                    const twin = tabs.some((one) => one !== path && nameOf(one) === nameOf(path));
                    return (
                        <div
                            key={path}
                            className='filesx-open-file'
                            data-here={path === file || undefined}
                            onAuxClick={(event) => {
                                if (event.button !== 1) return;
                                event.preventDefault();
                                want(path);
                            }}
                        >
                            <button type='button' title={`/${path}`} aria-current={path === file ? 'page' : undefined} onClick={() => path !== file && void open(path)}>
                                {changed.includes(path) && <span className='filesx-dot filesx-unsaved' role='img' aria-label={t('not_saved')} />}
                                <bdi dir='ltr'>{nameOf(path)}</bdi>
                                {twin && (
                                    <bdi dir='ltr' className='filesx-open-place'>
                                        {nameOf(folderOf(path)) || '/'}
                                    </bdi>
                                )}
                            </button>
                            <button type='button' className='filesx-open-close' aria-label={t('close_file', { name: nameOf(path) })} onClick={() => want(path)}>
                                <Icon icon={X} aria-hidden />
                            </button>
                        </div>
                    );
                })}
            </div>
            {file !== undefined && !narrow && (
                <button type='button' className='filesx-plain' aria-pressed={beside !== null} aria-label={t('beside')} title={t('beside')} onClick={besideNow}>
                    <Icon icon={Columns2} className='filesx:size-4' aria-hidden />
                </button>
            )}
            <button type='button' className='filesx-plain' aria-label={t('go')} title={`${t('go')} (Ctrl+P)`} aria-keyshortcuts='Control+P' onClick={() => ask({ kind: 'go' })}>
                <Icon icon={Sign} className='filesx:size-4' aria-hidden />
            </button>
            <Dialog open={closing !== null} onClose={() => setClosing(null)} title={t('close_title', { name: nameOf(closing ?? '') })} preventExternalClose={busy} hideCloseIcon={busy}>
                <p className='filesx-asked'>{t('close_help')}</p>
                <Dialog.Footer>
                    <div className='filesx-acts'>
                        <Button color='grey' isSecondary disabled={busy} onClick={() => setClosing(null)}>
                            {t('cancel')}
                        </Button>
                        <Button
                            color='red'
                            isSecondary
                            disabled={busy}
                            onClick={() => {
                                const path = closing;
                                setClosing(null);
                                if (path) void close(path);
                            }}
                        >
                            {t('throw_away')}
                        </Button>
                        <Button isLoading={busy} onClick={() => void save()}>
                            {t('save')}
                        </Button>
                    </div>
                </Dialog.Footer>
            </Dialog>
        </div>
    );
}
