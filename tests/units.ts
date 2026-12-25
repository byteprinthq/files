import { fileURLToPath } from 'node:url';
// node tests/units.ts
import assert from 'node:assert/strict';
import { checkJson, checkProperties } from '../src/check.ts';
import { readFileSync } from 'node:fs';
import { read } from '../scripts/lang.mjs';
import { compare, fold, linesOf, pairs } from '../src/diff.ts';
import { clean, isPackedText, isText, pictureKind } from '../src/paths.ts';
import { plan, split, type Way } from '../src/names.ts';

const json = (text: string, key: string | null, line?: number) => {
    const found = checkJson(text);
    assert.equal(found?.key ?? null, key, text);
    if (line) assert.equal(found?.line, line, text);
};
json('', null);
json('{"a": [1, -2.5e3, true, null, "x\\u00e9"], "b": {}}', null);
json('{\n "a": 1\n "b": 2\n}', 'json_comma', 2);
json('{\n "a": 1,\n}', 'json_last_comma', 2);
json('[1, 2,\n]', 'json_last_comma', 1);
json('{\n a: 1\n}', 'json_key', 2);
json("{\n 'a': 1\n}", 'json_quotes', 2);
json('{\n "a" 1\n}', 'json_colon', 2);
json('{\n "a": yes\n}', 'json_word', 2);
json('{\n "a": 01\n}', 'json_word', 2);
json('{\n "a": ,\n}', 'json_value', 2);
json('{\n "a": "x\n}', 'json_open_text', 2);
json('{\n "a": "\\x"\n}', 'json_backslash', 2);
json('{\n "a": [1, 2}\n', 'json_wrong_close', 2);
json('{\n "a": [\n1, 2', 'json_open', 2);
json('{}\n{}', 'json_more', 2);
json('// hello\n{}', 'json_comment', 1);
json('{"a": 1 /* x */}', 'json_comment');
json('tru', 'json_word');
json('{"a":', 'json_open');
json('['.repeat(200000), 'json_open');
json('\uFEFF{"a":1}', null);
// Whatever JSON.parse refuses, a place is found for it; what it takes is never refused.
const start = '{"a": [1, "b", {"c": null}], "d": -1.5e3, "e": "\\n\\u0041"}';
for (let i = 0; i < start.length; i++)
    for (const sign of ['', ',', '"', '}', ']', '{', 'x', '\\', ':', '\n', '0', '-']) {
        const text = start.slice(0, i) + sign + start.slice(i + 1);
        let fine = true;
        try {
            JSON.parse(text);
        } catch {
            fine = false;
        }
        assert.equal(checkJson(text) === null, fine, text);
    }

const properties = (text: string, key: string | null, line?: number) => {
    const found = checkProperties(text);
    assert.equal(found?.key ?? null, key, text);
    if (line) assert.equal(found?.line, line, text);
};
properties('#x\n!y\n\na=1\nb:2\nc 3\nd=\n e = 4\nmotd=\\u00a7aHi', null);
properties('a=1\nnothing', 'properties_sign', 2);
properties('a=1\n=2', 'properties_name', 2);
properties('a=1\nb=2\na=3', 'properties_twice', 3);
properties('motd=\\u00g1', 'properties_unicode', 1);
properties('path=C:\\\\user', null);
properties('a=1,\\\n  2,\\\n  3\nb', 'properties_sign', 4);

const both = (a: string, b: string) => {
    const [left, right] = [linesOf(a), linesOf(b)];
    const rows = compare(left, right);
    assert.deepEqual(rows.filter((row) => row.kind !== 'new').map((row) => row.text), left);
    assert.deepEqual(rows.filter((row) => row.kind !== 'gone').map((row) => row.text), right);
    rows.filter((row) => row.left).forEach((row) => assert.equal(left[row.left! - 1], row.text));
    rows.filter((row) => row.right).forEach((row) => assert.equal(right[row.right! - 1], row.text));
    return rows;
};
assert.equal(both('a\nb\nc', 'a\nx\nc').filter((row) => row.kind !== 'same').length, 2);
assert.equal(both('a\nb\nc\nd', 'a\nc\nd').filter((row) => row.kind !== 'same').length, 1);
both('', 'a\nb');
both('a', '');
both('', '');
let seed = 7;
const chance = (most: number) => (seed = (seed * 48271) % 2147483647) % most;
for (let n = 0; n < 500; n++) both(Array.from({ length: chance(30) }, () => 'abcd'[chance(4)]).join('\n'), Array.from({ length: chance(30) }, () => 'abcd'[chance(4)]).join('\n'));
const long = Array.from({ length: 20000 }, (_, i) => `line ${i}`);
const other = long.map((line, i) => (i % 40 ? line : `${line}!`));
const began = performance.now();
const rows = compare(long, other);
assert.equal(rows.filter((row) => row.kind !== 'same').length, 1000);
compare(long, long.map((line) => `${line}?`));
console.log('two comparisons of 20000 lines:', Math.round(performance.now() - began), 'ms');
const parts = fold(pairs(compare(long.slice(0, 100), other.slice(0, 100))));
assert.deepEqual(parts.map((part) => part.same), [false, true, false, true, false, true]);
assert.equal(parts.flatMap((part) => part.pairs).length, 100);

const way: Way = { find: '', replace: '', pattern: false, before: '', after: '', letters: 'keep', number: null };
const to = (names: string[], change: Partial<Way>, there: string[] = names) => plan(names, { ...way, ...change }, new Set(there)).map((one) => one.wrong ?? one.to);
assert.deepEqual(split('a.tar.gz'), ['a', '.tar.gz']);
assert.deepEqual(split('.env'), ['.env', '']);
assert.deepEqual(split('README'), ['README', '']);
assert.deepEqual(to(['a.b.txt'], { find: '.', replace: '-' }), ['a-b.txt']);
assert.deepEqual(to(['a1.txt', 'b2.txt'], { find: '(\\w)(\\d)', replace: '$2$1', pattern: true }), ['1a.txt', '2b.txt']);
assert.deepEqual(to(['a.txt'], { find: 'a', replace: '$&$&' }), ['$&$&.txt']);
assert.deepEqual(to(Array.from({ length: 10 }, (_, i) => `x${i}.log`), { find: '\\d', pattern: true, number: 1 }).slice(0, 2), ['x01.log', 'x02.log']);
assert.deepEqual(to(['a.txt', 'b.txt'], { find: '[ab]', replace: 'c', pattern: true }), ['twice', 'twice']);
assert.deepEqual(to(['a.txt'], { find: 'a', replace: 'b' }, ['a.txt', 'b.txt']), ['taken']);
assert.deepEqual(to(['a.txt'], { find: 'a', replace: 'x/y' }), ['sign']);
assert.deepEqual(to(['a.txt'], { after: 'x'.repeat(300) }), ['long']);
assert.throws(() => to(['a'], { find: '(', pattern: true }));

assert.equal(clean('//a/./b/../c/'), 'a/c');
assert.equal(clean('../../x'), 'x');
assert.ok(isText('a/server.properties') && isText('eula') && !isText('a.jar'));
assert.ok(isPackedText('logs/1.log.gz') && !isPackedText('a.tar.gz') && !isPackedText('a.tgz'));
assert.equal(pictureKind('x/Icon.PNG'), 'image/png');
console.log('fine');

// The English words that come with the page, for the case that none can be loaded.
const words = read('en', 'ui', fileURLToPath(new URL('../resources/lang', import.meta.url))) as Record<string, string>;
assert.equal(words.title, 'File tools');
assert.equal(words.line, 'Line {{line}}:');
assert.equal(Object.keys(words).length, [...readFileSync(new URL('../resources/lang/en/ui.php', import.meta.url), 'utf8').matchAll(/^ {4}'/gm)].length);
