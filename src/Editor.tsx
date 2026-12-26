import { Button, Dialog, Icon, useCurrentServerRequired, useDebouncedCallback, usePanelLocation, type ViewProps } from '@pterodactyl/sdk';
import { FileText, History, Table2 } from 'lucide-react';
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { toTool, useAbout } from './api';
import { Go } from './Go';
import { kindOf, type Mistake } from './check';
import { Changed } from './desk/Beside';
import { draftOf, dropDraft, keepDraft, mark, openTab } from './desk/desk';
import { onLeave } from './desk/leave';
import { setNow } from './desk/now';
import { toLine } from './line';
import { findMistake } from './mistake';
import { clean } from './paths';
import { opened } from './recent';
import { isTable } from './desk/kinds';
import type { SheetHandle } from './views/Sheet';
import { useWords } from './words';

const Sheet = lazy(() => import('./views/Sheet'));

/** A layer over the panel's editor: goes to a line, looks for mistakes, asks before a broken file is saved. */
export default function Editor({ model, Default, className }: ViewProps<'server.files.editor'>) {
    const { uuid, identifier } = useCurrentServerRequired().attributes;
    const { t, ready } = useWords();
    const { data: about } = useAbout(uuid);
    const box = useRef<HTMLDivElement>(null);
    const search = usePanelLocation().search as { line?: unknown };
    const line = Number(search.line) || 0;
    const path = clean(model.path);
    const kind = ready && about?.parts.check && !model.isNew && !model.readOnly ? kindOf(model.name) : null;
    const [mistake, setMistake] = useState<Mistake | null>(null);
    const [asking, setAsking] = useState(false);
    const answer = useRef<((save: boolean) => void) | null>(null);
    const asked = useRef(0);
    const helps = about?.parts.helps;

    useEffect(() => {
        if (helps && !model.isNew) opened(uuid, path);
    }, [helps, model.isNew, uuid, path]);
    useEffect(() => (line > 0 && box.current ? toLine(box.current, line) : undefined), [line, path]);
    useEffect(() => setMistake(null), [path]);
    // Left while the question was open: then nothing is saved.
    useEffect(() => () => answer.current?.(false), []);

    const look = async (text = model.read()): Promise<Mistake | null> => {
        const turn = ++asked.current;
        const found = await findMistake(uuid, kind, text);
        // An older answer does not replace a newer one.
        if (turn === asked.current) setMistake(found);
        return found;
    };
    const later = useDebouncedCallback(() => void look(), 900);
    // Once by itself when the text has come, so that an old mistake shows, too.
    useEffect(() => {
        if (kind && model.content) void look(model.content);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [kind, path, model.content]);

    // --- A CSV file as a table over the same text ---
    const sheet = useRef<SheetHandle>(null);
    const [tabled, setTabled] = useState(true);
    const table = isTable(path) && !model.isNew && !!about?.parts.open;
    const layered = useMemo(
        () => ({
            ...model,
            save: async () => {
                sheet.current?.flush();
                if (kind && (await look())) {
                    setAsking(true);
                    const go = await new Promise<boolean>((resolve) => (answer.current = resolve));
                    answer.current = null;
                    setAsking(false);
                    if (!go) return false;
                }
                return model.save();
            },
        }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [model, kind]
    );
    const press = (event: KeyboardEvent) => {
        // The editor saves on Ctrl+S past the button, so the question has to come before it.
        if (kind && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.code === 'KeyS') {
            event.preventDefault();
            event.stopPropagation();
            if (!model.saving && !asking) void layered.save();
        }
    };
    const show = () => {
        answer.current?.(false);
        // The dialog gives the focus back when it has closed; the line comes after that.
        if (mistake) setTimeout(() => box.current && toLine(box.current, mistake.line), asking ? 250 : 0);
    };

    // --- The text that is not saved stays with the tab ---
    const keeps = !!about?.parts.desk && !model.isNew && !model.readOnly;
    const draft = useRef(!model.isNew && !model.readOnly ? draftOf(uuid, path) : null);
    // The panel's editor begins with what the model holds, so the draft has to be there before it is drawn.
    const [begun, setBegun] = useState(() => !draft.current || draft.current.text === model.content);
    const [other, setOther] = useState(() => !!draft.current && draft.current.text !== model.content && draft.current.base !== mark(model.content));
    const [turn, setTurn] = useState(0);
    // What the file holds as far as we know.
    const saved = useRef(model.content);
    const leaving = useRef(false);
    const latest = useRef(model);
    latest.current = model;
    useLayoutEffect(() => {
        if (begun) return;
        if (draft.current) model.change(draft.current.text);
        setBegun(true);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    const keep = () => {
        if (!keeps || !begun || leaving.current) return;
        sheet.current?.flush();
        const text = latest.current.read();
        if (text === saved.current) dropDraft(uuid, path);
        else keepDraft(uuid, path, { text, base: mark(saved.current) });
    };
    const keeping = useRef(keep);
    keeping.current = keep;
    const keepSoon = useDebouncedCallback(() => keeping.current(), 300);
    const wasSaving = useRef(false);
    useEffect(() => {
        // Saved, by whatever way: from here on this is what the file holds.
        if (wasSaving.current && !model.saving && !model.dirty) saved.current = model.read();
        wasSaving.current = model.saving;
        keeping.current();
    }, [model, model.dirty, model.saving, keeps, begun]);
    useEffect(() => {
        if (keeps) openTab(uuid, path);
    }, [keeps, uuid, path]);
    useEffect(() => {
        if (!keeps) return;
        const now = () => keeping.current();
        window.addEventListener('pagehide', now);
        const stop = onLeave(async () => {
            now();
            if (!latest.current.dirty) return true;
            leaving.current = true;
            // The panel asks before a text is lost. It lies with its tab now, so there is nothing to ask.
            const text = latest.current.read();
            latest.current.change(saved.current);
            setTimeout(() => {
                // Nobody went anywhere after all.
                if (!leaving.current) return;
                leaving.current = false;
                latest.current.change(text);
            }, 1500);
            await new Promise((resolve) => setTimeout(resolve, 40));
            return true;
        });
        return () => {
            window.removeEventListener('pagehide', now);
            stop();
            // What was typed in the last moment. When we went ourselves, it is there already.
            now();
            leaving.current = false;
        };
    }, [keeps]);
    useEffect(() => {
        if (model.isNew) return;
        return setNow({ path, save: () => layered.save(), toLine: (line) => box.current && toLine(box.current, line) });
    }, [path, model.isNew, layered]);
    const takeFile = () => {
        model.change(saved.current);
        dropDraft(uuid, path);
        setOther(false);
        // The editor is drawn anew, or it would go on with the old text.
        setTurn(turn + 1);
    };
    const say = (one: Mistake) => t(`check_${one.key}`, one.values);

    return (
        <div
            ref={box}
            className='filesx-editor'
            onKeyDownCapture={press}
            onKeyUp={() => {
                if (kind) later();
                keepSoon();
            }}
            onInput={() => keepSoon()}
            onPointerUp={() => keepSoon()}
        >
            {ready && !model.isNew && (about?.parts.versions || mistake || table) && (
                <div className='filesx-over'>
                    <p className='filesx-mistake' role='status'>
                        {mistake && (
                            <>
                                <span className='filesx-dot' aria-hidden />
                                <span>
                                    {t('line', { line: mistake.line })} {say(mistake)}
                                </span>
                                <button type='button' className='filesx-quiet' onClick={show}>
                                    {t('show_line')}
                                </button>
                            </>
                        )}
                    </p>
                    {table && (
                        <button
                            type='button'
                            className='filesx-tool'
                            onClick={() => {
                                sheet.current?.flush();
                                // The editor is drawn anew and begins with what the table wrote.
                                setTurn(turn + 1);
                                setTabled(!tabled);
                            }}
                        >
                            <Icon icon={tabled ? FileText : Table2} aria-hidden />
                            {t(tabled ? 'as_text' : 'as_table')}
                        </button>
                    )}
                    {about?.parts.versions && (
                        <Go destination={toTool(identifier, 'versions', { file: path })} className='filesx-tool'>
                            <Icon icon={History} aria-hidden />
                            {t('tab_versions')}
                        </Go>
                    )}
                </div>
            )}
            {other && <Changed onTake={takeFile} onKeep={() => setOther(false)} />}
            {begun && !(table && tabled) && <Default key={turn} model={layered} className={className} />}
            {begun && table && tabled && (
                <Suspense fallback={null}>
                    <Sheet key={turn} ref={sheet} text={model.read()} name={model.name} readOnly={model.readOnly} onChange={(text) => latest.current.change(text)} />
                    {!model.readOnly && (
                        <footer className='filesx-view-save'>
                            <span className='filesx-help' role='status'>
                                {model.dirty ? t('not_saved') : ''}
                            </span>
                            <Button isLoading={model.saving} disabled={model.saving} onClick={() => void layered.save()}>
                                {t('save')}
                            </Button>
                        </footer>
                    )}
                </Suspense>
            )}
            <Dialog open={asking} onClose={() => answer.current?.(false)} title={t('mistake_title')}>
                {mistake && (
                    <p>
                        {t('line', { line: mistake.line })} {say(mistake)}
                    </p>
                )}
                <p className='filesx-help'>{t('mistake_help')}</p>
                <Dialog.Footer>
                    <div className='filesx-acts'>
                        <Button color='grey' isSecondary onClick={() => answer.current?.(true)}>
                            {t('save_anyway')}
                        </Button>
                        <Button onClick={show}>{t('show_line')}</Button>
                    </div>
                </Dialog.Footer>
            </Dialog>
        </div>
    );
}
