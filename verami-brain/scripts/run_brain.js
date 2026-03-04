import { spawnSync } from 'child_process';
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

const steps = [
  run('extract', new URL('./extract_tasks.js', import.meta.url).pathname),
  run('audit', new URL('./repo_audit.js', import.meta.url).pathname),
  run('issues', new URL('./create_issues.js', import.meta.url).pathname),
  run('roadmap', new URL('./roadmap.js', import.meta.url).pathname)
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
