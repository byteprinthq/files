// The sum for panels without https has to be the one of the browser and of the program on the node.
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { Sum, sumOf } from '../src/large/sum.ts';

const right = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
for (const size of [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000, 100_001]) {
    const bytes = randomBytes(size);
    const one = new Sum();
    one.add(bytes);
    assert.equal(one.end(), right(bytes), `${size}`);
    const parts = new Sum();
    for (let at = 0; at < size; at += 37) parts.add(bytes.subarray(at, at + 37));
    assert.equal(parts.end(), right(bytes), `${size} in parts`);
}
const large = randomBytes(5 << 20);
assert.equal(await sumOf(new Blob([large])), right(large));
const started = performance.now();
const slow = new Sum();
slow.add(large);
assert.equal(slow.end(), right(large));
const took = performance.now() - started;
Object.defineProperty(globalThis, 'crypto', { value: {} });
assert.equal(await sumOf(new Blob([large])), right(large), 'without the one of the browser');
console.log(`large: fine, ${Math.round(5000 / took)} MB a second without the browser's own`);
