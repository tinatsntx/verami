import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { writeJson, PATHS, nowIso } from './_lib.js';

function run(label, file) {
  const start = Date.now();
  const r = spawnSync('node', [file], { stdio: 'pipe', encoding: 'utf8' });
  const ms = Date.now() - start;
  return {
    label,
    exitCode: r.status,
    durationMs: ms,
    stdout: (r.stdout || '').trim(),
    stderr: (r.stderr || '').trim()
  };
}

const scriptPath = rel => fileURLToPath(new URL(rel, import.meta.url));

const steps = [
  run('extract', scriptPath('./extract_tasks.js')),
  run('audit', scriptPath('./repo_audit.js')),
  run('issues', scriptPath('./create_issues.js')),
  run('roadmap', scriptPath('./roadmap.js'))
];

const ok = steps.every(s => s.exitCode === 0);
const report = {
  ok,
  ranAt: nowIso(),
  steps
};

writeJson(PATHS.runlog, report);

for (const s of steps) {
  console.log(`[${s.label}] exit=${s.exitCode} ${s.durationMs}ms`);
  if (s.stdout) console.log(s.stdout);
  if (s.stderr) console.error(s.stderr);
}

if (!ok) process.exit(1);
