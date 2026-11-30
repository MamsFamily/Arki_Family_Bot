// Retain a reviewable integration patch for the SEPARATE Nexus project.
// .local is an imported working copy and is intentionally excluded from Git.
// No patch is applied and no external project is changed by this script.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const workspace = path.join(root, '.local/lenexus-bridge');
const newFiles = [
  'artifacts/api-server/src/lib/advent-bridge.ts',
  'artifacts/api-server/src/routes/advent.ts',
  'artifacts/api-server/tests/advent.test.ts',
  'artifacts/arki-tribes/src/lib/advent.ts',
  'artifacts/arki-tribes/src/components/advent-calendar.tsx',
  'artifacts/arki-tribes/src/components/advent-calendar.css',
];
function removeOnce(text, addition) {
  if (!text.includes(addition)) throw new Error(`Integration anchor missing: ${addition.trim()}`);
  return text.replace(addition, '');
}
const updates = {
  'artifacts/api-server/src/routes/tribes.ts': text =>
    removeOnce(removeOnce(text, 'import adventRouter from "./advent";\n'), 'router.use(adventRouter);\n'),
  'artifacts/arki-tribes/src/pages/home.tsx': text =>
    removeOnce(removeOnce(text, 'import { AdventCalendar } from "@/components/advent-calendar";\n'), '        <AdventCalendar />\n'),
  'artifacts/api-server/test.mjs': text => {
    text = removeOnce(text, 'const adventOut = path.resolve(import.meta.dirname, "node_modules/.cache/advent-test.mjs");\n');
    if (!text.includes(',["tests/advent.test.ts",adventOut]') || !text.includes('out,guideOut,adventOut')) throw new Error('Test runner integration missing.');
    return text.replace(',["tests/advent.test.ts",adventOut]', '').replace('out,guideOut,adventOut', 'out,guideOut');
  },
};

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'lenexus-advent-patch-'));
try {
  let patch = '';
  const read = file => fs.readFileSync(path.join(workspace, file), 'utf8');
  for (const file of newFiles) {
    const source = read(file).replace(/\n?$/, '\n');
    const lines = source.split('\n').slice(0, -1);
    patch += `diff --git a/${file} b/${file}\nnew file mode 100644\n--- /dev/null\n+++ b/${file}\n@@ -0,0 +1,${lines.length} @@\n`;
    patch += lines.map(line => `+${line}\n`).join('');
  }
  for (const [file, original] of Object.entries(updates)) {
    const current = read(file), previous = original(current);
    const before = path.join(fixture, file), after = path.join(fixture, `${file}.updated`);
    fs.mkdirSync(path.dirname(before), { recursive: true });
    fs.writeFileSync(before, previous); fs.writeFileSync(after, current);
    const diff = spawnSync('diff', ['-u', '--label', `a/${file}`, '--label', `b/${file}`, before, after], { encoding: 'utf8' });
    if (diff.status !== 1) throw new Error(`Could not export ${file}: ${diff.stderr}`);
    patch += `diff --git a/${file} b/${file}\n${diff.stdout}`;
    fs.unlinkSync(after);
  }
  const output = path.join(root, 'nexus-bridge/lenexus-advent.patch');
  fs.writeFileSync(output, patch);
  // Dry-run only against synthetic copies, NEVER against the real Nexus.
  const check = spawnSync('git', ['apply', '--check', output], { cwd: fixture, encoding: 'utf8' });
  if (check.status !== 0) throw new Error(check.stderr || 'Integration patch check failed.');
  console.log(`Nexus Advent patch exported and checked (${Buffer.byteLength(patch)} bytes). No external changes made.`);
} finally { fs.rmSync(fixture, { recursive: true, force: true }); }
