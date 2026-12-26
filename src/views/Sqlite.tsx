import { Alert, Button, Dialog, Input, Label, Select, Spinner } from '@pterodactyl/sdk';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { CellSeen } from '../formats/talk.ts';
import { bytes, count } from '../when';
import { useWords } from '../words';
import type { Reader } from './load';
import { Wrong } from './View';

const PAGE = 100;
type Place = [number, number][] | null;

/** The tables of a SQLite file. Only to read: a server that runs holds the file open, and a change from outside could break it. */
export default function Sqlite({ reader, wal, far, onReload }: { reader: Reader; wal: Uint8Array | null; far: boolean; onReload: () => void }) {
    const { t } = useWords();
    const { data, error, isPending } = useQuery({ queryKey: ['files', 'sqlite', reader.id], queryFn: () => reader.ask('sqlite', { wal }), gcTime: 0, staleTime: Infinity, retry: false });
    const [table, setTable] = useState(0);
    const [text, setText] = useState('');
    const [wanted, setWanted] = useState('');
    useEffect(() => {
        const late = setTimeout(() => setWanted(text.trim()), 300);
        return () => clearTimeout(late);
    }, [text]);
    if (isPending)
        return (
            <div className='filesx-view-wait'>
                <Spinner />
            </div>
        );
    if (!data) return <Wrong error={error} />;
    const open = data.tables[table];
    return (
        <div className='filesx-sqlite'>
            <p className='filesx-help'>
                {t('sqlite_help')} {data.wal && t('sqlite_wal')}{' '}
                <button type='button' className='filesx-quiet' onClick={onReload}>
                    {t('look_again')}
                </button>
            </p>
            {!open ? (
                <Alert type='info'>{t('sqlite_empty')}</Alert>
            ) : (
                <>
                    <div className='filesx-view-head'>
                        <div className='filesx-view-pick'>
                            <Label htmlFor='filesx-table'>{t('sqlite_table')}</Label>
                            <Select id='filesx-table' value={String(table)} onChange={(value) => setTable(Number(value))} options={data.tables.map((one, i) => ({ value: String(i), label: one.name }))} />
                        </div>
                        <Input type='search' value={text} onChange={(event) => setText(event.target.value)} placeholder={t('sqlite_find')} aria-label={t('sqlite_find')} className='filesx-view-find' />
                    </div>
                    <Table key={`${table} ${wanted}`} reader={reader} table={table} columns={open.columns} text={wanted} far={far} />
                </>
            )}
        </div>
    );
}

function Table({ reader, table, columns, text, far }: { reader: Reader; table: number; columns: string[]; text: string; far: boolean }) {
    const { t, locale } = useWords();
    // Where each page so far began: the file can only be read forward, so the way back is remembered.
    const [places, setPlaces] = useState<Place[]>([null]);
    const [seen, setSeen] = useState<{ name: string; cell: CellSeen } | null>(null);
    const at = places.length - 1;
    const { data, error, isPending } = useQuery({
        queryKey: ['files', 'rows', reader.id, table, text, at],
        queryFn: () => reader.ask('rows', { table, from: places[at], most: PAGE, text }),
        gcTime: 60_000,
        staleTime: Infinity,
        retry: false,
    });
    const { data: total } = useQuery({ queryKey: ['files', 'total', reader.id, table], queryFn: () => reader.ask('total', { table }), enabled: !far && !text, gcTime: 60_000, staleTime: Infinity, retry: false });
    if (error) return <Wrong error={error} />;
    const next = data?.next;
    return (
        <>
            <div className='filesx-sheet' tabIndex={0} dir='ltr' aria-busy={isPending}>
                {isPending ? (
                    <div className='filesx-view-wait'>
                        <Spinner />
                    </div>
                ) : (
                    <table>
                        <thead>
                            <tr>
                                {columns.map((name, i) => (
                                    <th key={i} scope='col'>
                                        <bdi>{name}</bdi>
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {data?.rows.map((row, i) => (
                                <tr key={row.id ?? `${at} ${i}`}>
                                    {row.cells.map((cell, n) => (
                                        <td key={n} data-kind={cell.kind}>
                                            <Value cell={cell} onOpen={() => setSeen({ name: columns[n], cell })} />
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
            {data && !data.rows.length && <Alert type='info'>{t(text ? (next ? 'sqlite_not_yet' : 'nothing_found') : 'sqlite_no_rows')}</Alert>}
            <footer className='filesx-pages'>
                <span className='filesx-help filesx:tabular-nums' role='status'>
                    {data && data.rows.length > 0 && !text && (total ? t('rows_of', { from: count(at * PAGE + 1, locale), to: count(at * PAGE + data.rows.length, locale), all: count(total, locale) }) : t('rows_from', { from: count(at * PAGE + 1, locale), to: count(at * PAGE + data.rows.length, locale) }))}
                    {data && text && t('rows_looked', { hits: count(data.rows.length, locale), rows: count(data.seen, locale) })}
                </span>
                <Button color='grey' isSecondary disabled={at === 0} onClick={() => setPlaces(places.slice(0, -1))}>
                    {t('page_back')}
                </Button>
                <Button color='grey' isSecondary disabled={!next} onClick={() => next && setPlaces([...places, next])}>
                    {t(text ? 'look_on' : 'page_next')}
                </Button>
            </footer>
            {seen && (
                <Dialog open onClose={() => setSeen(null)} title={<bdi dir='ltr'>{seen.name}</bdi>}>
                    <div className='filesx-preview'>
                        <pre className='filesx-plain-text' dir='ltr' tabIndex={0}>
                            {seen.cell.text}
                        </pre>
                        {'cut' in seen.cell && seen.cell.cut && <p className='filesx-help'>{t('cell_cut')}</p>}
                    </div>
                </Dialog>
            )}
        </>
    );
}

function Value({ cell, onOpen }: { cell: CellSeen; onOpen: () => void }) {
    const { t } = useWords();
    if (cell.kind === 'null') return <span className='filesx-help'>{t('cell_null')}</span>;
    if (cell.kind === 'blob') return <span className='filesx-help'>{t('cell_blob', { size: bytes(cell.size) })}</span>;
    if (cell.text.length <= 60 && !cell.text.includes('\n')) return <bdi>{cell.text}</bdi>;
    return (
        <button type='button' className='filesx-cell-long' onClick={onOpen}>
            <bdi>{cell.text.slice(0, 60)}</bdi>…
        </button>
    );
}
