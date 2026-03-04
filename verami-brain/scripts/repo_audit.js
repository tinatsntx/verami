import fs from 'fs';
import path from 'path';
import {
  PATHS,
  REPO_ROOT,
  readJson,
  writeJson,
  walkFiles,
  markdownTable,
  nowIso
} from './_lib.js';

const tasks = readJson(PATHS.tasks, []);
if (!tasks.length) {
  console.log('audit: no tasks');
  process.exit(0);
}

const files = walkFiles(REPO_ROOT, {
  ignore: [
    '.git',
    'node_modules',
    'dist',
    'build',
    '.next',
    'coverage',
    '.openclaw',
    'verami-brain/threads',
    'verami-brain/reports'
  ]
});

const index = files.map(full => {
  const rel = path.relative(REPO_ROOT, full).replace(/\\/g, '/');
  let text = '';
  try {
    const stat = fs.statSync(full);
    if (stat.size <= 800_000) text = fs.readFileSync(full, 'utf8').toLowerCase();
  } catch {
    text = '';
  }
  return { rel: rel.toLowerCase(), text };
});

function tokensFor(task) {
  const base = `${task.feature} ${task.description || ''}`.toLowerCase();
  const words = base.match(/[a-z][a-z0-9_-]{3,}/g) || [];
  const stop = new Set(['feature', 'verami', 'thread', 'should', 'with', 'that', 'from', 'this', 'then', 'into', 'have', 'will', 'your', 'using', 'flow', 'task']);
  return [...new Set(words.filter(w => !stop.has(w)).slice(0, 14))];
}

const audited = tasks.map(task => {
  const wantedFiles = Array.isArray(task.files_likely_needed) ? task.files_likely_needed.map(f => String(f).toLowerCase()) : [];
  const toks = tokensFor(task);

  let fileMatchCount = 0;
  for (const wf of wantedFiles) {
    if (!wf) continue;
    if (index.some(i => i.rel.includes(wf))) fileMatchCount += 1;
  }

  let keywordHits = 0;
  for (const i of index) {
    if (!i.text) continue;
    let local = 0;
    for (const t of toks) {
      if (i.rel.includes(t) || i.text.includes(t)) local += 1;
    }
    if (local >= Math.min(3, Math.max(1, Math.floor(toks.length / 3)))) keywordHits += 1;
  }

  let auditStatus = 'not_implemented';
  if (fileMatchCount >= 2 || keywordHits >= 12) auditStatus = 'implemented';
  else if (fileMatchCount >= 1 || keywordHits >= 5) auditStatus = 'partial';

  return {
    ...task,
    audit: {
      status: auditStatus,
      file_match_count: fileMatchCount,
      keyword_hit_files: keywordHits,
      audited_at: nowIso()
    }
  };
});

writeJson(PATHS.status, audited);

const rows = audited
  .sort((a, b) => {
    const rank = { high: 0, medium: 1, low: 2 };
    return (rank[a.priority] ?? 9) - (rank[b.priority] ?? 9);
  })
  .map(t => [
    t.feature,
    t.priority,
    t.status,
    t.audit.status,
    t.github_issue_url ? 'linked' : 'none',
    t.source_thread_file
  ]);

const md = [
  '# Verami Implementation Status',
  '',
  `Generated: ${new Date().toString()}`,
  '',
  markdownTable(
    ['Feature', 'Priority', 'Workflow status', 'Repo audit', 'GitHub issue', 'Source thread'],
    rows
  ),
  ''
].join('\n');

fs.writeFileSync(PATHS.report, md);
console.log(`audit: files_indexed=${index.length} tasks=${audited.length}`);
