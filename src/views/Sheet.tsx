import { Button, Icon } from '@pterodactyl/sdk';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { addRow, dropRow, readTable, setCell, writeTable, type Table } from '../formats/csv.ts';
import { count } from '../when';
import { useWords } from '../words';

export interface SheetHandle {
    /** Puts what was typed last into the text, before it is saved or left. */
    flush(): void;
}
const HEIGHT = 34;
const COLUMNS = 60;

/** A CSV file as a table over the same text the editor holds. Lines nobody touches stay as they are, to the last space. */
export default function Sheet({ text, name, readOnly, onChange, ref }: { text: string; name: string; readOnly: boolean; onChange: (text: string) => void; ref?: Ref<SheetHandle> }) {
    const { t, locale } = useWords();
    const [table, setTable] = useState<Table>(() => readTable(text, name));
    const late = useRef<ReturnType<typeof setTimeout>>(undefined);
    const waiting = useRef<Table | null>(null);
    const send = useRef(onChange);
    send.current = onChange;
    const flush = () => {
        clearTimeout(late.current);
        const last = waiting.current;
        waiting.current = null;
        if (last) send.current(writeTable(last));
    };
    useImperativeHandle(ref, () => ({ flush }), []);
    useEffect(() => flush, []);
    const change = (next: Table) => {
        if (next === table) return;
        setTable(next);
        waiting.current = next;
        clearTimeout(late.current);
        // The whole text is written anew each time: not for every key.
        late.current = setTimeout(flush, 400);
    };

    const box = useRef<HTMLDivElement>(null);
    const [view, setView] = useState({ top: 0, height: 600 });
    useEffect(() => {
        const one = box.current;
        if (!one) return;
        const watch = new ResizeObserver(([entry]) => setView((view) => ({ ...view, height: entry.contentRect.height })));
        watch.observe(one);
        return () => watch.disconnect();
    }, []);
    const columns = useMemo(() => Math.min(COLUMNS, table.rows.slice(0, 5000).reduce((most, row) => Math.max(most, row.cells.length), 1)), [table]);
    const head = table.rows[0];
    const total = Math.max(0, table.rows.length - 1);
    const first = Math.max(0, Math.floor(view.top / HEIGHT) - 6);
    const last = Math.min(total, first + Math.ceil(view.height / HEIGHT) + 12);

    const go = (event: KeyboardEvent<HTMLInputElement>, row: number, column: number) => {
        if (event.nativeEvent.isComposing) return;
        const to = event.key === 'Enter' || event.key === 'ArrowDown' ? row + 1 : event.key === 'ArrowUp' ? row - 1 : null;
        if (to === null || to < 0 || to >= table.rows.length) return;
        event.preventDefault();
        const one = box.current;
        if (one && to > 0) {
            const top = (to - 1) * HEIGHT;
            if (top < one.scrollTop) one.scrollTop = top;
            else if (top + HEIGHT * 3 > one.scrollTop + view.height) one.scrollTop = top + HEIGHT * 3 - view.height;
        }
        requestAnimationFrame(() => box.current?.querySelector<HTMLInputElement>(`[data-cell='${to} ${column}']`)?.focus());
    };
    const cells = (row: number) =>
        Array.from({ length: columns }, (_, column) => (
            <input
                key={column}
                data-cell={`${row} ${column}`}
                value={table.rows[row]?.cells[column] ?? ''}
                readOnly={readOnly}
                spellCheck={false}
                autoComplete='off'
                aria-label={t('cell', { row: row + 1, column: table.rows[0]?.cells[column] || column + 1 })}
                onChange={(event) => change(setCell(table, row, column, event.target.value))}
                onKeyDown={(event) => go(event, row, column)}
            />
        ));
    const grid = { gridTemplateColumns: `72px repeat(${columns}, minmax(140px, 1fr))` };
    return (
        <div className='filesx-csv'>
            <div ref={box} className='filesx-sheet filesx-sheet-edit' dir='ltr' role='group' aria-label={name} onScroll={({ currentTarget }) => setView({ top: currentTarget.scrollTop, height: currentTarget.clientHeight })}>
                <div className='filesx-sheet-head' style={grid}>
                    <span className='filesx-sheet-number'>1</span>
                    {head && cells(0)}
                </div>
                <div className='filesx-sheet-body' style={{ height: total * HEIGHT }}>
                    {Array.from({ length: Math.max(0, last - first) }, (_, i) => first + i + 1).map((row) => (
                        <div key={row} className='filesx-sheet-row' style={{ ...grid, transform: `translateY(${(row - 1) * HEIGHT}px)` }}>
                            <span className='filesx-sheet-number'>
                                {row + 1}
                                {!readOnly && (
                                    <button type='button' aria-label={t('row_drop', { row: row + 1 })} title={t('row_drop', { row: row + 1 })} onClick={() => change(dropRow(table, row))}>
                                        <Icon icon={Trash2} aria-hidden />
                                    </button>
                                )}
                            </span>
                            {cells(row)}
                        </div>
                    ))}
                </div>
            </div>
            <footer className='filesx-pages'>
                <span className='filesx-help filesx:tabular-nums'>
                    {t('sheet_sum', { rows: count(table.rows.length, locale), columns: count(columns, locale) })} {columns === COLUMNS && t('sheet_wide', { count: COLUMNS })}
                </span>
                {!readOnly && (
                    <Button
                        color='grey'
                        isSecondary
                        onClick={() => {
                            change(addRow(table, table.rows.length - 1));
                            requestAnimationFrame(() => box.current && (box.current.scrollTop = box.current.scrollHeight));
                        }}
                    >
                        <Icon icon={Plus} className='filesx:size-4' aria-hidden /> {t('row_add')}
                    </Button>
                )}
            </footer>
        </div>
    );
}
