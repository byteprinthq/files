import type { Kind } from './nbt.ts';
import type { Reason } from './bytes.ts';

/** What a page and the reader behind it (a Web Worker, see worker.ts) say to each other. Only plain values pass. */
export interface Entry {
    path: string;
    folder: boolean;
    size: number;
    modified: number | null;
    closed?: 'crypted' | 'method' | 'link';
}
export interface TagSeen {
    /** Its place among the ones around it. */
    at: number;
    name: string | null;
    kind: Kind;
    value: string;
    /** How many are in it, for what holds others. */
    count: number | null;
}
export interface TableSeen {
    name: string;
    columns: string[];
    sql: string;
}
export type CellSeen = { text: string; kind: 'text' | 'number' | 'null'; cut?: boolean } | { kind: 'blob'; size: number; text: string };
export interface Lines {
    rows: { id: string | null; cells: CellSeen[] }[];
    /** Where the next page begins; null after the last line. */
    next: [number, number][] | null;
    seen: number;
}
export interface Questions {
    archive: { ask: null; answer: Entry[] };
    take: { ask: { at: number; most: number }; answer: Uint8Array };
    nbt: { ask: null; answer: { pack: string | null; little: boolean; root: TagSeen } };
    tags: { ask: { way: number[]; from: number; most: number }; answer: TagSeen[] };
    numbers: { ask: { way: number[]; most: number }; answer: string[] };
    find: { ask: { text: string; most: number }; answer: { way: number[]; names: string[]; tag: TagSeen }[] };
    change: { ask: { way: number[]; typed: string }; answer: TagSeen | null };
    written: { ask: null; answer: Uint8Array };
    sqlite: { ask: { wal: Uint8Array | null }; answer: { tables: TableSeen[]; others: string[]; wal: boolean } };
    rows: { ask: { table: number; from: [number, number][] | null; most: number; text: string }; answer: Lines };
    total: { ask: { table: number }; answer: number | null };
    gunzip: { ask: { most: number }; answer: Uint8Array };
}
export type What = keyof Questions;
export type ToReader = { bytes: Uint8Array } | { far: number } | { id: number; what: What; ask: unknown } | { piece: number; bytes: Uint8Array | null };
export type FromReader = { id: number; answer: unknown } | { id: number; reason: Reason } | { piece: number; from: number; length: number };
