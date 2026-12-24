import { Button, Dialog, http, Icon, useCurrentServerRequired, useDebouncedCallback, usePanelLocation, type ViewProps } from '@pterodactyl/sdk';
import { History } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { address, toTool, useAbout } from './api';
import { Go } from './Go';
import { checkJson, checkProperties, kindOf, type Mistake } from './check';
import { toLine } from './line';
import { clean } from './paths';
import { opened } from './recent';
import { useWords } from './words';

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
        let found: Mistake | null = null;
        if (kind === 'json') found = checkJson(text);
        else if (kind === 'properties') found = checkProperties(text);
        else if (kind === 'yaml' && text.trim() && text.length <= 512 * 1024) {
            try {
                const { data } = await http.post<{ line: number | null; kind?: string; name?: string }>(`${address(uuid)}/check`, text, { headers: { 'Content-Type': 'text/plain' }, transformRequest: (data: string) => data, timeout: 8000 });
                if (data.line) found = { line: data.line, key: `yaml_${data.kind ?? 'other'}`, values: { name: data.name ?? '' } };
            } catch {
                // No answer is no reason to keep somebody from saving.
            }
        }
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

    const layered = useMemo(
        () => ({
            ...model,
            save: async () => {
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
        if (kind && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 's') {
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
    const say = (one: Mistake) => t(`check_${one.key}`, one.values);

    return (
        <div ref={box} className='filesx-editor' onKeyDownCapture={press} onKeyUp={kind ? () => later() : undefined}>
            {ready && !model.isNew && (about?.parts.versions || mistake) && (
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
                    {about?.parts.versions && (
                        <Go destination={toTool(identifier, 'versions', { file: path })} className='filesx-tool'>
                            <Icon icon={History} aria-hidden />
                            {t('tab_versions')}
                        </Go>
                    )}
                </div>
            )}
            <Default model={layered} className={className} />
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
