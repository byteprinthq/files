// The tabs stay in one row on a phone, and the open one is brought into sight: node tests/tabs.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const rule = (name) => read('src/styles.css').match(new RegExp(`^\\${name} \\{([^}]*)\\}`, 'm'))[1];
assert.match(rule('.filesx-tabs'), /overflow-x: auto/);
assert.doesNotMatch(rule('.filesx-tabs'), /flex-wrap: wrap/);
assert.match(rule('.filesx-tab'), /flex: none/);
assert.match(read('src/Page.tsx'), /scrollIntoView/);
console.log('tabs: in one row');
