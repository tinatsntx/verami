import fs from 'fs';
import { PATHS, readJson, nowIso } from './_lib.js';

const tasks = readJson(PATHS.status, readJson(PATHS.tasks, []));

if (!Array.isArray(tasks) || tasks.length === 0) {
  const md = `# Verami CTO Weekly Memo\n\nGenerated: ${new Date().toString()}\n\nNo tasks found yet. Run \`npm run thread-sync\` first.\n`;
  fs.writeFileSync(PATHS.report.replace('implementation-status', 'cto-weekly-memo'), md);
  console.log('cto-memo: no tasks');
  process.exit(0);
}

const priorityRank = { high: 0, medium: 1, low: 2 };
const byPriority = (a, b) => (priorityRank[a.priority] ?? 9) - (priorityRank[b.priority] ?? 9);

const implemented = tasks.filter(t => t.audit?.status === 'implemented' || t.status === 'done');
const inProgress = tasks.filter(t => t.audit?.status === 'partial' || t.status === 'in_progress');
const planned = tasks.filter(t => !implemented.includes(t) && !inProgress.includes(t));

const topBacklog = planned.sort(byPriority).slice(0, 8);
const topInProgress = inProgress.sort(byPriority).slice(0, 6);

const areaCount = {};
for (const t of tasks) {
  const area = (t.github_issue_url && /area:(matching|payments|ux|growth|security)/.exec(t.github_issue_url)) ? RegExp.$1 : (t.category || 'general');
  areaCount[area] = (areaCount[area] || 0) + 1;
}

const sprintCandidates = [...planned, ...inProgress]
  .sort(byPriority)
  .slice(0, 5)
  .map(t => `- ${t.feature} (${t.priority})${t.github_issue_url ? ` — ${t.github_issue_url}` : ''}`)
  .join('\n') || '- (none)';

const fmt = (arr, n = 6) => arr.slice(0, n).map(t => `- ${t.feature} (${t.priority})${t.github_issue_url ? ` — ${t.github_issue_url}` : ''}`).join('\n') || '- (none)';

const md = `# Verami CTO Weekly Memo\n\nGenerated: ${new Date().toString()}\n\n## Snapshot\n- Total tasks: ${tasks.length}\n- Implemented: ${implemented.length}\n- In Progress: ${inProgress.length}\n- Planned: ${planned.length}\n- Generated at: ${nowIso()}\n\n## Top backlog (highest priority)\n${fmt(topBacklog, 8)}\n\n## In progress focus\n${fmt(topInProgress, 6)}\n\n## Suggested sprint (next 5)\n${sprintCandidates}\n\n## Risks\n- Open loops with no issue link: ${tasks.filter(t => !t.github_issue_url && (t.audit?.status !== 'implemented')).length}\n- Security-category tasks pending: ${tasks.filter(t => (t.category || '').toLowerCase().includes('security') && t.audit?.status !== 'implemented').length}\n- Stale planned tasks (>7 days old): ${tasks.filter(t => {
  const c = Date.parse(t.created_at || 0);
  return c && (Date.now() - c > 7 * 24 * 3600 * 1000) && (t.audit?.status !== 'implemented');
}).length}\n\n## This week recommendations\n1. Close 2 highest-priority planned tasks before adding new feature scope.\n2. Keep one reliability/security task in every sprint cycle.\n3. Use issue labels \`area:*\` + \`priority:*\` to maintain execution clarity.\n`;

const out = PATHS.report.replace('implementation-status.md', 'cto-weekly-memo.md');
fs.writeFileSync(out, md);
console.log(`cto-memo: written ${out}`);
