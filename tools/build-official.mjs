// Assembles the official RISC-V tests with GNU binutils (not our assembler) into build/official.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), bin = 'C:/msys64/ucrt64/bin/', tp = path.join(root, 'third_party');
const out = path.join(root, 'build/official');
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
process.env.PATH = 'C:\\msys64\\ucrt64\\bin;' + process.env.PATH;
const run = (t, a) => execFileSync(bin + t, a, { stdio: ['ignore', 'pipe', 'pipe'] }).toString();
const lines = [], skipped = [];
function build(name, src, inc, defs, ref) {
  const o = path.join(out, name);
  try {
    run('gcc.exe', ['-E', '-undef', '-x', 'assembler-with-cpp', '-D__riscv', '-D__riscv_xlen=32', ...defs, ...inc.map(i => '-I' + i), src, '-o', o + '.s']);
    // One jalr test says `la x0, 5b`, which newer assemblers refuse; this is the same size and does the same nothing.
    fs.writeFileSync(o + '.s', fs.readFileSync(o + '.s', 'utf8').replace(/\bla\s+x0\s*,\s*5b\b/g, 'auipc x0,0; nop'));
    run('riscv64-unknown-elf-as.exe', ['-march=rv32i_zicsr_zifencei', '-mabi=ilp32', o + '.s', '-o', o + '.o']);
    run('riscv64-unknown-elf-ld.exe', ['-m', 'elf32lriscv', '-T', path.join(root, 'tests/arch-env/link.ld'), o + '.o', '-o', o + '.elf']);
    run('riscv64-unknown-elf-objcopy.exe', ['-O', 'binary', o + '.elf', o + '.bin']);
  } catch (e) { skipped.push(name + ': ' + String(e.stderr || e).split('\n').find(l => /rror/.test(l))); return; }
  const sym = Object.fromEntries(run('riscv64-unknown-elf-nm.exe', [o + '.elf']).split(/\r?\n/).map(l => l.split(' ')).map(a => [a[2], parseInt(a[0], 16)]));
  const words = Math.max(32768, 1 << Math.ceil(Math.log2(((sym._end || 0) + 4096) / 4)));
  lines.push([name, o + '.bin', words, sym.tohost && !ref ? sym.tohost : 0, sym.begin_signature || 0, sym.end_signature || 0, ref || '-'].join('\t'));
}
const rt = path.join(tp, 'riscv-tests');
for (const set of ['rv32ui', 'rv32mi']) for (const f of fs.readdirSync(path.join(rt, 'isa', set)).filter(f => f.endsWith('.S')).sort())
  build(`${set}-${f.slice(0, -2)}`, path.join(rt, 'isa', set, f), [path.join(rt, 'env/p'), path.join(rt, 'env'), path.join(rt, 'isa/macros/scalar')], []);
const at = path.join(tp, 'riscv-arch-test/riscv-test-suite');
for (const set of ['I', 'privilege', 'Zifencei']) {
  const d = path.join(at, 'rv32i_m', set);
  for (const f of fs.readdirSync(path.join(d, 'src')).filter(f => f.endsWith('.S')).sort()) {
    const n = f.slice(0, -2);
    build(`arch-${set}-${n}`, path.join(d, 'src', f), [path.join(root, 'tests/arch-env'), path.join(at, 'env')], ['-DXLEN=32', '-DTEST_CASE_1=True', ...(set === 'privilege' ? ['-Drvtest_mtrap_routine=True'] : [])], path.join(d, 'references', n + '.reference_output'));
  }
}
fs.writeFileSync(path.join(out, 'manifest.tsv'), lines.join('\n') + '\n');
console.log(`${lines.length} official tests built, ${skipped.length} could not be`);
for (const s of skipped) console.log('  ' + s);
