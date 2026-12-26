/** A table in a text. A line nobody touched is written back as it was, to the last space. */
export interface Table {
    split: string;
    end: string;
    /** The text ends with a line end. */
    closed: boolean;
    rows: Line[];
}
export interface Line {
    cells: string[];
    /** As it stood in the file. null when it was changed here. */
    raw: string | null;
}
const splits = [',', ';', '\t', '|'];

export function readTable(text: string, name = ''): Table {
    const split = /\.tsv$/i.test(name) ? '\t' : guess(text);
    const rows: Line[] = [];
    let cells: string[] = [];
    let cell = '';
    let start = 0;
    let end = '';
    let i = 0;
    const row = (until: number) => {
        cells.push(cell);
        rows.push({ cells, raw: text.slice(start, until) });
        cells = [];
        cell = '';
    };
    while (i < text.length) {
        const sign = text[i];
        if (sign === '"' && cell === '' && (i === start || text[i - 1] === split)) {
            // Up to the quote that is alone.
            i++;
            for (;;) {
                const next = text.indexOf('"', i);
                if (next < 0) {
                    cell += text.slice(i);
                    i = text.length;
                    break;
                }
                cell += text.slice(i, next);
                i = next + 1;
                if (text[i] !== '"') break;
                cell += '"';
                i++;
            }
        } else if (sign === split) {
            cells.push(cell);
            cell = '';
            i++;
        } else if (sign === '\n' || sign === '\r') {
            const long = sign === '\r' && text[i + 1] === '\n' ? 2 : 1;
            end ||= text.slice(i, i + long);
            row(i);
            i += long;
            start = i;
        } else {
            let next = i + 1;
            while (next < text.length && text[next] !== split && text[next] !== '\n' && text[next] !== '\r') next++;
            cell += text.slice(i, next);
            i = next;
        }
    }
    const closed = start === text.length && rows.length > 0;
    if (!closed && text) row(text.length);
    return { split, end: end || '\n', closed, rows };
}

function guess(text: string): string {
    const head = text.slice(0, 20_000).replace(/"(?:[^"]|"")*"/g, '').split(/\r\n?|\n/).filter(Boolean).slice(0, 20);
    let best = ',';
    let points = 0;
    for (const split of splits) {
        const counts = head.map((line) => line.split(split).length - 1);
        const least = Math.min(...counts);
        // The one that stands in every line, and in every line as often.
        const now = least > 0 ? least * 2 + (counts.every((one) => one === counts[0]) ? 100 : 0) : (counts[0] ?? 0) / 100;
        if (now > points) [best, points] = [split, now];
    }
    return best;
}

export const writeCell = (cell: string, split: string) => (cell.includes('"') || cell.includes(split) || /[\r\n]/.test(cell) || cell !== cell.trim() ? `"${cell.replace(/"/g, '""')}"` : cell);
export const writeTable = ({ split, end, closed, rows }: Table) => rows.map((row) => row.raw ?? row.cells.map((cell) => writeCell(cell, split)).join(split)).join(end) + (closed && rows.length ? end : '');

export const setCell = (table: Table, row: number, column: number, value: string): Table => {
    const line = table.rows[row];
    if (!line || (line.cells[column] ?? '') === value) return table;
    const cells = [...line.cells];
    while (cells.length <= column) cells.push('');
    cells[column] = value;
    return { ...table, rows: table.rows.with(row, { cells, raw: null }) };
};
export const addRow = (table: Table, after: number): Table => ({ ...table, rows: table.rows.toSpliced(after + 1, 0, { cells: Array.from({ length: Math.max(1, table.rows[0]?.cells.length ?? 1) }, () => ''), raw: null }) });
export const dropRow = (table: Table, row: number): Table => ({ ...table, rows: table.rows.toSpliced(row, 1) });
