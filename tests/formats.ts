// The readers of foreign files, with good ones and hostile ones: node tests/formats.ts
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { deflateRawSync, deflateSync, gzipSync } from 'node:zlib';
import { openArchive, safe } from '../src/formats/archive.ts';
import { crc32, inHand, sniff, Trouble, type Source } from '../src/formats/bytes.ts';
import { addRow, dropRow, readTable, setCell, writeTable } from '../src/formats/csv.ts';
import { bytesFor, change, openNbt, readText, valueOf, writeNbt, writeText, type Tag } from '../src/formats/nbt.ts';
import { Sqlite, type Place } from '../src/formats/sqlite.ts';

const refused = async (what: string, act: () => unknown, ...reasons: string[]) => {
    try {
        await act();
    } catch (error) {
        assert.ok(error instanceof Trouble, `${what}: ${error}`);
        if (reasons.length) assert.ok(reasons.includes(error.reason), `${what}: ${error.reason}`);
        return;
    }
    assert.fail(`${what} was taken`);
};
/** Read piece by piece as from a node, and counted. */
const far = (bytes: Uint8Array): Source & { asked: number; got: number } => ({
    size: bytes.length,
    far: true,
    asked: 0,
    got: 0,
    async read(from, length) {
        this.asked++;
        this.got += length;
        if (from < 0 || from + length > bytes.length) throw new Trouble('broken');
        return bytes.slice(from, from + length);
    },
});
const text = (value: string) => new TextEncoder().encode(value);

// --- zip and tar ---
interface Member { name: string; data?: Uint8Array; method?: number; says?: number; crc?: number; flags?: number; mode?: number }
function zip(members: Member[], before = 0): Uint8Array {
    const body: Buffer[] = [Buffer.alloc(before, 35)];
    const list: Buffer[] = [];
    let at = 0;
    for (const { name, data = new Uint8Array(), method = 8, says, crc, flags = 0x800, mode = 0 } of members) {
        const packed = method === 8 ? deflateRawSync(data) : Buffer.from(data);
        const label = Buffer.from(name);
        const own = Buffer.alloc(30);
        own.writeUInt32LE(0x04034b50, 0);
        own.writeUInt16LE(label.length, 26);
        const head = Buffer.alloc(46);
        head.writeUInt32LE(0x02014b50, 0);
        head[5] = 3;
        head.writeUInt16LE(flags, 8);
        head.writeUInt16LE(method, 10);
        head.writeUInt16LE((46 << 9) | (12 << 5) | 25, 14);
        head.writeUInt32LE(crc ?? crc32(data), 16);
        head.writeUInt32LE(packed.length, 20);
        head.writeUInt32LE(says ?? data.length, 24);
        head.writeUInt16LE(label.length, 28);
        head.writeUInt32LE((mode << 16) >>> 0, 38);
        head.writeUInt32LE(at, 42);
        body.push(own, label, packed);
        list.push(head, label);
        at += 30 + label.length + packed.length;
    }
    const length = list.reduce((sum, one) => sum + one.length, 0);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(members.length, 8);
    end.writeUInt16LE(members.length, 10);
    end.writeUInt32LE(length, 12);
    end.writeUInt32LE(at, 16);
    return new Uint8Array(Buffer.concat([...body, ...list, end]));
}
const good = zip([{ name: 'plugins/' }, { name: 'plugins/ملف.yml', data: text('a: 1\n') }, { name: 'raw.bin', data: Uint8Array.of(1, 2, 3), method: 0 }]);
for (const source of [inHand(good), far(good), inHand(zip([{ name: 'plugins/' }, { name: 'plugins/ملف.yml', data: text('a: 1\n') }, { name: 'raw.bin', data: Uint8Array.of(1, 2, 3), method: 0 }], 700))]) {
    const { kind, entries } = await openArchive(source);
    assert.equal(kind, 'zip');
    assert.deepEqual(entries.map((one) => [one.path, one.folder, one.size]), [['plugins', true, 0], ['plugins/ملف.yml', false, 5], ['raw.bin', false, 3]]);
    assert.equal(new TextDecoder().decode(await entries[1].take(100)), 'a: 1\n');
    assert.deepEqual([...(await entries[2].take(100))], [1, 2, 3]);
    await refused('larger than allowed', () => entries[1].take(4), 'too_big');
}
const one = async (member: Member) => (await openArchive(inHand(zip([member])))).entries[0];
await refused('a bomb that lies about its size', async () => (await one({ name: 'a', data: new Uint8Array(20_000_000), says: 10 })).take(100_000), 'bomb');
await refused('a wrong sum', async () => (await one({ name: 'a', data: text('abc'), crc: 5 })).take(100), 'broken');
await refused('less than it says', async () => (await one({ name: 'a', data: text('abc'), says: 9 })).take(100), 'broken');
await refused('with a password', async () => (await one({ name: 'a', data: text('abc'), flags: 1 })).take(100), 'crypted');
assert.equal((await one({ name: 'a', data: text('/etc/passwd'), mode: 0o120777 })).closed, 'link');
assert.equal((await one({ name: 'a', data: text('abc'), method: 12 })).closed, 'method');
for (let i = 0; i < good.length; i++) {
    for (const cut of [good.slice(0, i), good.map((byte, n) => (n === i ? byte ^ 0xff : byte))]) {
        try {
            for (const entry of (await openArchive(inHand(cut))).entries) if (!entry.folder && !entry.closed) await entry.take(1000);
        } catch (error) {
            assert.ok(error instanceof Trouble, `zip broken at ${i}: ${error}`);
        }
    }
}
for (const [way, now] of [['a/b.txt', 'a/b.txt'], ['./a//b', 'a/b'], ['../a', null], ['a/../../b', null], ['/etc/passwd', null], ['C:/a', null], ['a\\..\\b', null], ['a\nb', null], ['', null], ['.', null], ['a'.repeat(256), null]] as const) assert.equal(safe(way), now, way);

function tar(members: { name: string; data?: Uint8Array; kind?: string; size?: number }[]): Uint8Array {
    const all: Buffer[] = [];
    for (const { name, data = new Uint8Array(), kind = '0', size = data.length } of members) {
        const head = Buffer.alloc(512);
        head.write(name, 0, 100);
        head.write('0000644', 100);
        head.write(size.toString(8).padStart(11, '0'), 124);
        head.write('14700000000', 136);
        head.write('        ', 148);
        head.write(kind, 156);
        head.write('ustar\x0000', 257);
        head.write(head.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, '0') + '\0 ', 148);
        all.push(head, Buffer.from(data), Buffer.alloc((512 - (data.length % 512)) % 512));
    }
    return new Uint8Array(Buffer.concat([...all, Buffer.alloc(1024)]));
}
const long = `${'deep/'.repeat(40)}end.txt`;
const packed = tar([{ name: './' , kind: '5' }, { name: './a.txt', data: text('hello') }, { name: '././@LongLink', data: text(`${long}\0`), kind: 'L' }, { name: 'cut', data: text('far') }, { name: 'link', kind: '2' }]);
for (const source of [inHand(packed), far(packed), inHand(new Uint8Array(gzipSync(packed)))]) {
    const { kind, entries } = await openArchive(source);
    assert.equal(kind, 'tar');
    assert.deepEqual(entries.map((entry) => [entry.path, entry.closed]), [['a.txt', undefined], [long, undefined], ['link', 'link']]);
    assert.equal(new TextDecoder().decode(await entries[1].take(100)), 'far');
}
await refused('a tar that is shorter than its file', () => openArchive(inHand(tar([{ name: 'a', data: text('x'), size: 1e9 }]))), 'broken');
await refused('no archive', () => openArchive(inHand(text('hello, this is only a text and no archive at all'))), 'other_kind');
await refused('packed, but no tar', () => openArchive(inHand(new Uint8Array(gzipSync(text('hello'))))), 'other_kind');

// --- csv ---
for (const table of ['a,b\n1,2\n', 'a;b;c\r\n"x;""y""";2;3\r\n', 'a\tb\n  1 ,2', '"line\nbreak",b\n,\n', 'one', '', 'a,b\n\n1,2\n', 'x|y\n1|2\n', '"open,b\n1,2']) assert.equal(writeTable(readTable(table)), table, JSON.stringify(table));
const sheet = readTable('name;price\r\n"Holz; hell";  1.50\r\nStein;2\r\n');
assert.deepEqual(sheet.rows.map((row) => row.cells), [['name', 'price'], ['Holz; hell', '  1.50'], ['Stein', '2']]);
assert.equal(writeTable(setCell(sheet, 2, 1, 'a;"b"')), 'name;price\r\n"Holz; hell";  1.50\r\nStein;"a;""b"""\r\n');
assert.equal(writeTable(dropRow(addRow(sheet, 0), 2)), 'name;price\r\n;\r\nStein;2\r\n');
assert.equal(setCell(sheet, 2, 1, '2'), sheet);
const many = readTable(Array.from({ length: 100_000 }, (_, i) => `${i},"n ${i}",x`).join('\n'));
assert.equal(many.rows.length, 100_000);

// --- nbt ---
const parts = (...all: (number[] | Uint8Array)[]) => new Uint8Array(Buffer.concat(all.map((part) => Buffer.from(part))));
const name = (value: string, little = false) => {
    const bytes = writeText(value, little);
    return parts(little ? [bytes.length & 255, bytes.length >> 8] : [bytes.length >> 8, bytes.length & 255], bytes);
};
const number = (kind: Parameters<typeof bytesFor>[0], value: string, little = false) => bytesFor(kind, value, little) as Uint8Array;
const level = (little: boolean, root = true) => {
    const int = (value: string) => number('int', value, little);
    return parts([10], root ? name('', little) : [], [4], name('seed', little), number('long', '-9223372036854775807', little), [8], name('motd', little), number('text', 'مرحبا 😀 \0!', little), [6], name('x', little), number('double', '0.1', little), [5], name('f', little), number('float', '0.1', little),
        [9], name('list', little), [1], int('3'), [1, 255, 128], [12], name('longs', little), int('2'), number('long', '9007199254740993', little), number('long', '-1', little), [10], name('in', little), [3], name('n', little), int('-5'), [0], [9], name('none', little), [0], int('0'), [0]);
};
const find = (tag: Tag, ...way: string[]): Tag => way.reduce((now, step) => now.tags?.find((one) => one.name === step) as Tag, tag);
for (const [file, pack, little] of [[level(false), null, false], [new Uint8Array(gzipSync(level(false))), 'gzip', false], [new Uint8Array(deflateSync(level(false))), 'deflate', false], [level(true), null, true], [level(false, false), null, false]] as const) {
    const nbt = await openNbt(file);
    assert.equal(nbt.pack, pack);
    assert.equal(nbt.little, little);
    const seen = (...way: string[]) => valueOf(nbt, find(nbt.root, ...way));
    assert.equal(seen('seed'), '-9223372036854775807', 'a long is never rounded');
    assert.equal(seen('motd'), 'مرحبا 😀 \0!');
    assert.equal(seen('x'), '0.1');
    assert.equal(seen('f'), '0.1');
    assert.equal(seen('in', 'n'), '-5');
    assert.deepEqual(find(nbt.root, 'list').tags?.map((tag) => valueOf(nbt, tag)), ['1', '-1', '-128']);
    const changed = change(nbt, find(nbt.root, 'motd'), 'a longer text than before, much longer');
    const back = await openNbt(await writeNbt(changed as typeof nbt));
    assert.equal(back.pack, pack);
    assert.equal(valueOf(back, find(back.root, 'motd')), 'a longer text than before, much longer');
    assert.equal(valueOf(back, find(back.root, 'seed')), '-9223372036854775807');
    // Changed back, it is the file from before, byte for byte.
    assert.deepEqual(Buffer.from((change(back, find(back.root, 'motd'), 'مرحبا 😀 \0!') as typeof nbt).bytes), Buffer.from(nbt.bytes));
}
const bedrock = level(true);
const headed = parts([10, 0, 0, 0], number('int', String(bedrock.length), true), bedrock);
const withHead = await openNbt(headed);
assert.equal(withHead.head, 8);
assert.equal(new DataView((change(withHead, find(withHead.root, 'motd'), 'x') as typeof withHead).bytes.buffer).getUint32(4, true), (change(withHead, find(withHead.root, 'motd'), 'x') as typeof withHead).bytes.length - 8);
for (const [kind, typed] of [['byte', '128'], ['short', '-32769'], ['int', '2147483648'], ['long', '9223372036854775808'], ['long', '1.5'], ['int', ''], ['double', 'abc'], ['float', '1e60'], ['int', '0x10'], ['text', 'x'.repeat(70_000)]] as const) assert.equal(bytesFor(kind, typed, false), null, `${kind} ${typed.slice(0, 20)}`);
assert.ok(bytesFor('long', '-9223372036854775808', false));
assert.equal(readText(writeText('\0 é € 😀')), '\0 é € 😀');
const deep = parts([10], name(''), ...Array.from({ length: 2000 }, () => parts([10], name('a'))), new Uint8Array(2001));
await refused('two thousand in each other', () => openNbt(deep), 'too_deep');
await refused('a list of a billion', () => openNbt(parts([10], name(''), [9], name('l'), [1, 0x3b, 0x9a, 0xca, 0])), 'broken');
await refused('a negative array', () => openNbt(parts([10], name(''), [7], name('l'), [255, 255, 255, 255, 0])), 'broken');
await refused('too many', () => openNbt(parts([10], name(''), [9], name('l'), [1], number('int', '2000000'), new Uint8Array(2_000_001))), 'too_many');
await refused('a bomb', () => openNbt(new Uint8Array(gzipSync(new Uint8Array(300 * 1024 * 1024)))), 'bomb');
await refused('a text', () => openNbt(text('hello')), 'broken');
const plainLevel = level(false);
for (let i = 0; i < plainLevel.length; i++)
    for (const bad of [plainLevel.slice(0, i), plainLevel.map((byte, n) => (n === i ? byte ^ 0xff : byte))])
        await openNbt(bad).catch((error) => assert.ok(error instanceof Trouble, `nbt broken at ${i}: ${error}`));

// --- sqlite ---
const box = mkdtempSync(join(tmpdir(), 'filesx-'));
try {
    const file = join(box, 'a.db');
    for (const [page, code] of [[4096, 'UTF-8'], [512, 'UTF-16le'], [65536, 'UTF-16be']] as const) {
        rmSync(file, { force: true });
        const db = new DatabaseSync(file);
        db.exec(`PRAGMA page_size=${page}; PRAGMA encoding='${code}'; PRAGMA journal_mode=delete;
            CREATE TABLE people (id INTEGER PRIMARY KEY AUTOINCREMENT, "the name" TEXT NOT NULL, -- a remark, with a comma
                points BIGINT DEFAULT 0, half REAL, data BLOB, kind VARCHAR(10), CHECK (points > -1), UNIQUE (id, kind));
            CREATE TABLE keyed (a TEXT, b INT, c TEXT, PRIMARY KEY (c, a)) WITHOUT ROWID;
            CREATE TABLE [empty one] (x); CREATE VIEW seen AS SELECT 1; CREATE INDEX i ON people (points);`);
        const add = db.prepare('INSERT INTO people ("the name", points, half, data, kind) VALUES (?, ?, ?, ?, ?)');
        db.exec('BEGIN');
        for (let i = 1; i <= 2500; i++) add.run(i === 7 ? 'long '.repeat(20_000) : `person ${i} ملف`, i === 3 ? 9007199254740993n : i === 4 ? null : i, i / 4, i % 5 ? null : Uint8Array.of(0, i & 255), i % 2 ? 'a' : 'b');
        const key = db.prepare('INSERT INTO keyed VALUES (?, ?, ?)');
        for (let i = 0; i < 900; i++) key.run(`a${i}`, i, `c${String(i).padStart(4, '0')}`);
        db.exec('COMMIT; ALTER TABLE people ADD COLUMN later TEXT;');
        db.close();
        const bytes = new Uint8Array(readFileSync(file));
        for (const source of [inHand(bytes), far(bytes)]) {
            const lite = await Sqlite.open(source);
            assert.deepEqual(lite.about.tables.map((one) => [one.name, one.shape]).sort(), [['empty one', 'rows'], ['keyed', 'index'], ['people', 'rows'], ['sqlite_sequence', 'rows']]);
            assert.deepEqual(lite.about.others, ['seen']);
            const people = lite.about.tables.find((one) => one.name === 'people')!;
            assert.deepEqual(people.columns, ['id', 'the name', 'points', 'half', 'data', 'kind', 'later']);
            let place: Place | null = null;
            let count = 0;
            do {
                const { rows, next }: Awaited<ReturnType<typeof lite.rows>> = await lite.rows(people, place, 100);
                for (const { cells } of rows) assert.equal(cells[0], BigInt(++count));
                if (count === 100) {
                    assert.equal(rows[2].cells[2], 9007199254740993n, 'a large number is never rounded');
                    assert.equal(rows[3].cells[2], null);
                    assert.equal(rows[4].cells[3], 1.25);
                    assert.deepEqual([...(rows[4].cells[4] as Uint8Array)], [0, 5]);
                    assert.equal((rows[6].cells[1] as string).length, 100_000);
                    assert.equal(rows[0].cells[1], 'person 1 ملف');
                    assert.equal(rows[0].cells[6], null);
                }
                place = next;
            } while (place);
            assert.equal(count, 2500);
            assert.equal(await lite.total(people), source.far ? null : 2500);
            const keyed = lite.about.tables.find((one) => one.name === 'keyed')!;
            const { rows } = await lite.rows(keyed, null, 10_000);
            assert.deepEqual(rows.map((row) => row.cells), Array.from({ length: 900 }, (_, i) => [`a${i}`, BigInt(i), `c${String(i).padStart(4, '0')}`]));
            assert.equal((await lite.rows(lite.about.tables.find((one) => one.name === 'empty one')!, null, 10)).rows.length, 0);
            const hits = await lite.rows(people, null, 200, (row) => row.cells.some((cell) => typeof cell === 'string' && cell.includes('person 24')));
            assert.equal(hits.rows.length, 111);
        }
        if (page === 512) {
            // Whatever is broken in it: a word for it, in finite time.
            for (let n = 0; n < 1500; n++) {
                const bad = bytes.slice();
                for (let i = 0; i < 6; i++) bad[n < 500 ? (n * 7 + i * 31) % 4096 : (n * 7919 + i * 104729) % bad.length] ^= 1 + ((n * 31 + i) % 255);
                try {
                    const lite = await Sqlite.open(inHand(bad));
                    for (const table of lite.about.tables) await lite.rows(table, null, 200);
                } catch (error) {
                    assert.ok(error instanceof Trouble, `sqlite broken ${n}: ${error}`);
                }
            }
            await Sqlite.open(inHand(bytes.slice(0, 700))).then((lite) => lite.rows(lite.about.tables[0], null, 5)).then(() => assert.fail('half a file'), (error) => assert.ok(error instanceof Trouble));
        }
    }
    // A program that is running has not put its last lines into the file yet.
    rmSync(file, { force: true });
    const db = new DatabaseSync(file);
    db.exec('PRAGMA journal_mode=wal; PRAGMA wal_autocheckpoint=0; CREATE TABLE t (x); INSERT INTO t VALUES (1)');
    db.exec('PRAGMA wal_checkpoint(TRUNCATE); INSERT INTO t VALUES (2); INSERT INTO t VALUES (3)');
    const [bytes, wal] = [new Uint8Array(readFileSync(file)), new Uint8Array(readFileSync(`${file}-wal`))];
    const values = async (log: Uint8Array | null) => {
        const lite = await Sqlite.open(inHand(bytes), log);
        return (await lite.rows(lite.about.tables[0], null, 10)).rows.map((row) => row.cells[0]);
    };
    assert.deepEqual(await values(null), [1n]);
    assert.deepEqual(await values(wal), [1n, 2n, 3n]);
    assert.deepEqual(await values(wal.slice(0, wal.length - 10)), [1n, 2n], 'a change that is not finished does not count');
    assert.deepEqual(await values(wal.map((byte, i) => (i === wal.length - 100 ? byte ^ 1 : byte))), [1n, 2n], 'nor a damaged one');
    db.close();
    writeFileSync(file, 'x');
    await refused('no database', () => Sqlite.open(inHand(text('x'.repeat(200)))), 'other_kind');
} finally {
    rmSync(box, { recursive: true, force: true });
}
assert.equal(sniff(text('%PDF-1.7')), 'pdf');
console.log('formats: fine');
