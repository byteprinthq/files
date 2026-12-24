import { Alert, Button, Checkbox, cn, Icon, Input, Label, Select, Spinner, useCurrentServerRequired, usePanelNavigate, useServerPermission } from '@pterodactyl/sdk';
import { File, Folder } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { toFile, toFolder, toTool, type About } from './api';
import { Go } from './Go';
import { look, type Found, type Question, type Result } from './look';
import { clean, folderOf, isText, nameOf } from './paths';
import { useReveal, Veiled } from './Veil';
import { bytes, count } from './when';
import { useWords } from './words';

const kinds: Record<string, string[]> = {
    settings: ['*.{yml,yaml,json,json5,toml,properties,conf,cfg,cnf,ini,xml,env}'],
    logs: ['*.{log,txt}'],
    scripts: ['*.{js,mjs,cjs,ts,lua,py,sh,bat,sk,cs,java,php,mcfunction}'],
    plugins: ['*.{jar,dll,zip}'],
    pictures: ['*.{png,jpg,jpeg,gif,webp,svg,ico}'],
};
/** So many files at first; more on request. */
const STEP = 60;

export default function Search({ about, text, folder }: { about: About; text: string; folder: string }) {
    const { uuid, identifier } = useCurrentServerRequired().attributes;
    const { t, locale } = useWords();
    const navigate = usePanelNavigate();
    const reads = useServerPermission('file.read-content');
    const whole = about.search.whole && reads;
    const [question, setQuestion] = useState<Question>({ text, folder, look_in: whole ? 'both' : 'names', only: [], same_case: false, whole_words: false, pattern: false });
    const [kind, setKind] = useState('all');
    const [own, setOwn] = useState('');
    const [result, setResult] = useState<Result | null>(null);
    const [shown, setShown] = useState(STEP);
    const running = useRef<AbortController | null>(null);
    const set = (change: Partial<Question>) => setQuestion((before) => ({ ...before, ...change }));

    const start = (asked: Question) => {
        if (!asked.text) return;
        running.current?.abort();
        const control = new AbortController();
        running.current = control;
        setShown(STEP);
        setResult({ running: true, files: [], end: null, problem: null });
        const only = kind === 'own' ? own.split(/[,\s]+/).filter(Boolean) : (kinds[kind] ?? []);
        void look(uuid, { ...asked, folder: clean(asked.folder), only }, control.signal, setResult);
    };
    const stop = () => {
        running.current?.abort();
        setResult((before) => before && { ...before, running: false });
    };
    const submit = (event: FormEvent) => {
        event.preventDefault();
        const place = clean(question.folder);
        void navigate({ ...toTool(identifier, 'search', { text: question.text, ...(place ? { folder: place } : {}) }), replace: true });
        start(question);
    };
    // Coming from the file manager with something typed there: go right away.
    const first = useRef(true);
    useEffect(() => {
        if (first.current && text) start(question);
        first.current = false;
        return () => {
            running.current?.abort();
            first.current = true;
        };
        // Only once per visit.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const files = result?.files ?? [];
    const hits = files.reduce((sum, file) => sum + file.lines.length + (file.named ? 1 : 0), 0);

    return (
        <div className='filesx:flex filesx:flex-col filesx:gap-4'>
            {!about.search.whole && (
                <Alert type='info' className='filesx-names-only'>
                    {t('names_only', { count: about.search.folders })} {about.search.message}
                </Alert>
            )}
            <form className='filesx-form filesx-box' onSubmit={submit} role='search'>
                <div className='filesx:flex filesx:flex-col filesx:gap-3 filesx:sm:flex-row'>
                    <Input className='filesx-text filesx:flex-1' type='search' aria-label={t('search_for')} placeholder={t(whole ? 'search_for' : 'search_name')} value={question.text} maxLength={300} autoFocus autoCapitalize='off' autoComplete='off' spellCheck={false} onChange={(event) => set({ text: event.target.value })} />
                    {result?.running ? (
                        <Button type='button' color='grey' isSecondary className='filesx-stop' onClick={stop}>
                            {t('stop')}
                        </Button>
                    ) : (
                        <Button type='submit' className='filesx-start' disabled={!question.text}>
                            {t('search')}
                        </Button>
                    )}
                </div>
                <div className='filesx-options filesx:grid filesx:gap-3 filesx:sm:grid-cols-3'>
                    {whole && (
                        <div>
                            <Label htmlFor='filesx-in'>{t('look_in')}</Label>
                            <Select id='filesx-in' value={question.look_in} onChange={(value) => set({ look_in: value as Question['look_in'] })} options={(['both', 'text', 'names'] as const).map((value) => ({ value, label: t(`in_${value}`) }))} />
                        </div>
                    )}
                    <div>
                        <Label htmlFor='filesx-kind'>{t('kind')}</Label>
                        <Select id='filesx-kind' value={kind} onChange={(value) => setKind(String(value))} options={['all', ...Object.keys(kinds), 'own'].map((value) => ({ value, label: t(`kind_${value}`) }))} />
                    </div>
                    <div>
                        <Label htmlFor='filesx-folder'>{t('folder')}</Label>
                        <Input id='filesx-folder' value={question.folder} placeholder={t('everywhere')} dir='ltr' autoCapitalize='off' autoComplete='off' spellCheck={false} onChange={(event) => set({ folder: event.target.value })} />
                    </div>
                    {kind === 'own' && (
                        <div className='filesx-rise filesx:sm:col-span-3'>
                            <Label htmlFor='filesx-own'>{t('own_kind')}</Label>
                            <Input id='filesx-own' value={own} placeholder='*.yml, plugins/*/lang/*' dir='ltr' autoCapitalize='off' spellCheck={false} onChange={(event) => setOwn(event.target.value)} />
                        </div>
                    )}
                </div>
                <div className='filesx-switches filesx:flex filesx:flex-wrap filesx:gap-x-6'>
                    {(['same_case', 'whole_words', 'pattern'] as const).map((key) => (
                        <label key={key} className='filesx-check'>
                            <Checkbox checked={question[key]} onChange={(on) => set({ [key]: on })} />
                            {t(key)}
                        </label>
                    ))}
                </div>
            </form>

            {result && (
                <section className='filesx-results' aria-busy={result.running}>
                    <p className='filesx-sum filesx:flex filesx:items-center filesx:gap-2 filesx:text-sm filesx-soft' role='status'>
                        {result.running && <Spinner size='small' />}
                        <span className='filesx:tabular-nums'>
                            {t(result.running ? 'finding' : 'found', { hits: count(hits, locale), files: count(files.length, locale) })}
                            {!result.running && result.end && !result.end.early && result.end.files > 0 && ` ${t('looked', { files: count(result.end.files, locale) })}`}
                        </span>
                    </p>
                    {result.problem && (
                        <Alert type='danger' className='filesx-problem'>
                            {result.problem}
                        </Alert>
                    )}
                    {result.end?.early && (
                        <Alert type='warning' className='filesx-early'>
                            {t(`stopped_${result.end.early}`, { hits: count(hits, locale), files: count(result.end.files, locale) })} {t(`early_${result.end.early}`)}
                        </Alert>
                    )}
                    {!result.running && !result.problem && !result.end && <p className='filesx-stopped filesx:text-sm filesx-soft'>{t('stopped_you')}</p>}
                    {!result.running && !result.problem && !files.length && <p className='filesx-none filesx-box filesx:text-center'>{t('none')}</p>}
                    {files.length > 0 && (
                        <ul className='filesx-found'>
                            {files.slice(0, shown).map((file) => (
                                <Hit key={file.path} file={file} id={identifier} reads={reads} />
                            ))}
                        </ul>
                    )}
                    {files.length > shown && (
                        <Button color='grey' isSecondary className='filesx-more filesx:w-full' onClick={() => setShown(shown + STEP * 4)}>
                            {t('show_more', { count: count(Math.min(STEP * 4, files.length - shown), locale), all: count(files.length - shown, locale) })}
                        </Button>
                    )}
                    {!result.running && result.end !== null && result.end.left_out > 0 && <p className='filesx-left-out filesx:text-sm filesx-soft'>{t('left_out', { count: count(result.end.left_out, locale) })}</p>}
                </section>
            )}
        </div>
    );
}

/** The panel sends this many lines of one file at most. */
const PER_FILE = 100;

function Hit({ file, id, reads }: { file: Found; id: string; reads: boolean }) {
    const { t, locale } = useWords();
    const [all, setAll] = useState(false);
    const opens = reads && !file.folder && (file.lines.length > 0 || isText(file.path));
    const folder = folderOf(file.path);
    // The name leads to the thing, or to the place where it lies.
    const to = opens ? toFile(id, file.path) : toFolder(id, file.folder ? file.path : folder);
    const lines = all ? file.lines : file.lines.slice(0, 8);

    return (
        <li className='filesx-hit filesx-box'>
            <div className='filesx-hit-head'>
                <Icon icon={file.folder ? Folder : File} className='filesx:size-4 filesx:shrink-0 filesx-soft' aria-hidden />
                <Go destination={to} className='filesx-name' dir='ltr'>
                    {nameOf(file.path)}
                </Go>
                {file.size !== null && !file.folder && <span className='filesx-size filesx:shrink-0 filesx:text-xs filesx:tabular-nums filesx-soft'>{bytes(file.size)}</span>}
                <Go destination={toFolder(id, folder)} className='filesx-place' title={t('open_folder')}>
                    <bdi dir='ltr'>{folder || t('root')}</bdi>
                </Go>
            </div>
            {lines.length > 0 && (
                <ul className='filesx-lines' dir='ltr'>
                    {lines.map((line) => (
                        <li key={line.line}>
                            <Line line={line} path={file.path} id={id} />
                        </li>
                    ))}
                </ul>
            )}
            {file.lines.length > lines.length && (
                <button type='button' className={cn('filesx-quiet', 'filesx-all-lines')} onClick={() => setAll(true)}>
                    {t('more_lines', { count: count(file.lines.length - lines.length, locale) })}
                </button>
            )}
            {all && file.lines.length >= PER_FILE && <p className='filesx-help'>{t('first_lines', { count: count(PER_FILE, locale) })}</p>}
        </li>
    );
}

function Line({ line, path, id }: { line: Found['lines'][number]; path: string; id: string }) {
    const { seen, button } = useReveal(line.text, { file: path }, line.line);
    return (
        <div className='filesx-line-row'>
            <Go destination={toFile(id, path, line.line)} className='filesx-line'>
                <span className='filesx-number'>{line.line}</span>
                <code>{seen ? seen.text.trimStart() : <Marked {...line} />}</code>
            </Go>
            {button}
        </div>
    );
}

/** Counted in characters, as the node does it: a smiley is one, not two. */
function Marked({ text, from, to }: { text: string; from: number; to: number }) {
    const signs = Array.from(text);
    return (
        <>
            <Veiled text={signs.slice(0, from).join('').trimStart()} />
            <mark>
                <Veiled text={signs.slice(from, to).join('')} />
            </mark>
            <Veiled text={signs.slice(to).join('')} />
        </>
    );
}
