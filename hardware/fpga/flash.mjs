// Makes the contents of the flash chip: node flash.mjs program.hex flash.bin [console.bin]
// The FPGA's own circuit goes at 0. At 256 KB: "FATH", the sum of all words, then 128 KB of program.
import { readFileSync, writeFileSync } from 'node:fs';
const [hex, out, circuit] = process.argv.slice(2), START = 0x40000, WORDS = 32768;
const words = readFileSync(hex, 'utf8').replace(/\/\/.*$/gm, '').trim().split(/\s+/).map(w => parseInt(w, 16));
if (words.length > WORDS || words.some(w => !(w >= 0))) throw new Error('not a program of at most 128 KB: ' + hex);
const image = Buffer.alloc(START + 8 + WORDS * 4, 0xff); image.fill(0, START);
if (circuit) { const c = readFileSync(circuit); if (c.length > START) throw new Error('circuit too big'); c.copy(image); }
image.write('FATH', START); image.writeUInt32LE(words.reduce((a, b) => (a + b) >>> 0, 0), START + 4);
words.forEach((w, i) => image.writeUInt32LE(w, START + 8 + i * 4));
writeFileSync(out, image);
