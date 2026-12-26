const K = new Uint32Array(64);
const FIRST = new Uint32Array(8);
// The fractional parts of the roots of the first primes, as FIPS 180-4 has them.
for (let n = 2, found = 0; found < 64; n++) {
    let prime = true;
    for (let by = 2; by * by <= n; by++) if (n % by === 0) prime = false;
    if (!prime) continue;
    const part = (root: number) => ((root - Math.floor(root)) * 2 ** 32) >>> 0;
    if (found < 8) FIRST[found] = part(Math.sqrt(n));
    K[found++] = part(Math.cbrt(n));
}

/** SHA-256 in steps. Only for panels without https: there a browser does not offer its own. */
export class Sum {
    private state = FIRST.slice();
    private rest = new Uint8Array(64);
    private held = 0;
    private size = 0;
    private words = new Uint32Array(64);

    add(bytes: Uint8Array) {
        this.size += bytes.length;
        let at = 0;
        if (this.held) {
            at = Math.min(64 - this.held, bytes.length);
            this.rest.set(bytes.subarray(0, at), this.held);
            this.held += at;
            if (this.held < 64) return;
            this.block(this.rest, 0);
            this.held = 0;
        }
        for (; at + 64 <= bytes.length; at += 64) this.block(bytes, at);
        this.rest.set(bytes.subarray(at), 0);
        this.held = bytes.length - at;
    }

    end(): string {
        const bits = this.size * 8;
        const tail = new Uint8Array(this.held < 56 ? 64 - this.held : 128 - this.held);
        tail[0] = 0x80;
        const view = new DataView(tail.buffer);
        view.setUint32(tail.length - 8, Math.floor(bits / 2 ** 32));
        view.setUint32(tail.length - 4, bits >>> 0);
        this.add(tail);
        return Array.from(this.state, (word) => word.toString(16).padStart(8, '0')).join('');
    }

    private block(bytes: Uint8Array, at: number) {
        const w = this.words;
        for (let i = 0; i < 16; i++, at += 4) w[i] = (bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3];
        for (let i = 16; i < 64; i++) {
            const x = w[i - 15];
            const y = w[i - 2];
            w[i] = w[i - 16] + w[i - 7] + (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10));
        }
        let [a, b, c, d, e, f, g, h] = this.state;
        for (let i = 0; i < 64; i++) {
            const one = (h + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0;
            const two = ((((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
            h = g;
            g = f;
            f = e;
            e = (d + one) | 0;
            d = c;
            c = b;
            b = a;
            a = (one + two) | 0;
        }
        [a, b, c, d, e, f, g, h].forEach((word, i) => (this.state[i] += word));
    }
}

export async function sumOf(part: Blob): Promise<string> {
    if (globalThis.crypto?.subtle) {
        const sum = await crypto.subtle.digest('SHA-256', await part.arrayBuffer());
        return Array.from(new Uint8Array(sum), (byte) => byte.toString(16).padStart(2, '0')).join('');
    }
    const sum = new Sum();
    // Little by little, so that the page stays quick.
    for (let at = 0; at < part.size; at += 1 << 20) {
        sum.add(new Uint8Array(await part.slice(at, at + (1 << 20)).arrayBuffer()));
        await new Promise((done) => setTimeout(done));
    }
    return sum.end();
}
