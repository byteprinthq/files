// What lies on the desk: open files, texts not saved yet, the tree as lines, the command field. node tests/desk.ts
import assert from 'node:assert/strict';

const box = new Map<string, string>();
let full = false;
const store = {
    get length() {
        return box.size;
    },
    key: (i: number) => [...box.keys()][i] ?? null,
    getItem: (name: string) => box.get(name) ?? null,
    setItem: (name: string, value: string) => {
        if (full) throw new Error('full');
        box.set(name, String(value));
    },
    removeItem: (name: string) => void box.delete(name),
};
let ask: ((event: { preventDefault(): void }) => void) | null = null;
Object.assign(globalThis, { sessionStorage: store, localStorage: store, PterodactylUser: { uuid: 'me' }, window: { addEventListener: (name: string, act: typeof ask) => name === 'beforeunload' && (ask = act), removeEventListener: () => {} }, addEventListener: (name: string, act: typeof ask) => name === 'beforeunload' && (ask = act), removeEventListener: () => {} });
const desk = await import('../src/desk/desk.ts');
const { arrange, fits, rowsOf, shownRows } = await import('../src/desk/rows.ts');
const { kindOf, isTable, mediaKind } = await import('../src/desk/kinds.ts');
const { inFolder, named } = await import('../src/views/way.ts');

desk.openTab('s', 'a.txt');
desk.openTab('s', 'b/c.yml');
desk.openTab('s', 'a.txt');
assert.deepEqual(desk.deskOf('s').tabs, ['a.txt', 'b/c.yml']);
desk.keepDraft('s', 'b/c.yml', { text: 'mine', base: desk.mark('old') });
assert.deepEqual(desk.deskOf('s').changed, ['b/c.yml']);
// A reload: everything is read from the window's store again.
desk.forget();
assert.deepEqual(desk.deskOf('s').tabs, ['a.txt', 'b/c.yml']);
assert.equal(desk.draftOf('s', 'b/c.yml')?.text, 'mine');
assert.deepEqual(desk.deskOf('other').tabs, []);
assert.equal(desk.draftOf('other', 'b/c.yml'), null);
// Too many: the oldest goes, never one with a text that is not saved.
for (let i = 0; i < 40; i++) desk.openTab('s', `file${i}.txt`);
assert.equal(desk.deskOf('s').tabs.length, 30);
assert.ok(desk.deskOf('s').tabs.includes('b/c.yml'));
assert.ok(!desk.deskOf('s').tabs.includes('a.txt'));
desk.dropDraft('s', 'b/c.yml');
assert.deepEqual(desk.deskOf('s').changed, []);
// No room in the store: the text stays in the page, nothing is thrown.
full = true;
desk.keepDraft('s', 'big.txt', { text: 'x'.repeat(100), base: '' });
assert.equal(desk.draftOf('s', 'big.txt')?.text.length, 100);
full = false;
// Nonsense in the store does no harm.
desk.forget();
box.set('filesx.desk.me.bad', '{"tabs":[1,"../../x","/a//b"],"beside":5}');
assert.deepEqual(desk.deskOf('bad'), { tabs: ['x', 'a/b'], beside: null, changed: [] });
box.set('filesx.desk.me.worse', '{{{');
assert.deepEqual(desk.deskOf('worse').tabs, []);
assert.notEqual(desk.mark('a'), desk.mark('b'));

const entry = (name: string, folder = false) => ({ name, folder, link: false, size: 0, modified: 0 });
assert.deepEqual(arrange([entry('b10'), entry('b2'), entry('z', true), entry('A')]).map((one) => one.name), ['z', 'A', 'b2', 'b10']);
const lists = new Map([['', [entry('x', true), entry('a')]], ['x', [entry('y', true)]], ['x/y', [entry('deep')]]]);
assert.deepEqual(rowsOf(lists, new Set(['x'])).map((one) => `${one.depth} ${one.path}`), ['0 x', '1 x/y', '0 a']);
assert.deepEqual(rowsOf(lists, new Set(['x', 'x/y']), new Set(['x'])).map((one) => one.path), ['x', 'x/y', 'x/y/deep', 'x/', 'a']);
const many = new Map([['', arrange(Array.from({ length: 10_000 }, (_, i) => entry(`file ${i}`)))]]);
const begun = performance.now();
const rows = rowsOf(many, new Set());
assert.equal(rows.length, 10_000);
const [from, to] = shownRows(32 * 5000, 800, 32, rows.length);
assert.ok(to - from < 50 && from < 5000 && to > 5025);
console.log(`10,000 lines: ${Math.round(performance.now() - begun)} ms`);
const best = (wanted: string, ...all: string[]) => all.map((one) => [fits(one, wanted), one] as const).filter(([points]) => points > 0).sort((a, b) => b[0] - a[0]).map(([, one]) => one);
assert.equal(best('server', 'plugins/observer.yml', 'server.properties', 'server/readme.txt')[0], 'server.properties');
assert.equal(best('spr', 'plugins/essentials.yml', 'server.properties')[0], 'server.properties');
assert.deepEqual(best('zzz', 'server.properties'), []);

for (const [name, kind] of [['a.YML', 'text'], ['Makefile', 'text'], ['x.PNG', 'picture'], ['level.dat', 'nbt'], ['a.tar.gz', 'archive'], ['log.gz', 'packed'], ['a.jar', 'archive'], ['r.0.0.mca', null], ['x.dll', null], ['core.db', 'sqlite'], ['save.sav', 'other'], ['a.pdf', 'pdf'], ['s.ogg', 'sound'], ['v.webm', 'video']] as const) assert.equal(kindOf(name), kind, name);
assert.ok(isTable('a/b.CSV') && !isTable('csv'));
assert.equal(mediaKind('a.MP3'), 'audio/mpeg');

const inside = [entry('x'), entry('y')].map((_, i) => ({ path: ['a/b/c.txt', 'a/d.txt'][i], folder: false, size: i + 1, modified: null })).concat({ path: 'a', folder: true, size: 0, modified: null }, { path: '../../evil', folder: false, size: 1, modified: null }, { path: '__proto__', folder: false, size: 1, modified: null });
assert.deepEqual(inFolder(inside, '').map((one) => [one.name, one.folder, one.size]), [['..', true, 1], ['a', true, 3], ['__proto__', false, 1]]);
assert.deepEqual(inFolder(inside, 'a').map((one) => one.path), ['a/b', 'a/d.txt']);
assert.deepEqual(named(inside, 'D.T', 10).map((one) => one.at), [1]);
console.log('desk: fine');
