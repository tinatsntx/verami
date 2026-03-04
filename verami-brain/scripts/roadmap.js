import fs from 'fs';
import { readJson, PATHS, nowIso } from './_lib.js';

const tasks = readJson(PATHS.status, readJson(PATHS.tasks, []));
if (!Array.isArray(tasks) || tasks.length === 0) {
  fs.writeFileSync(PATHS.roadmap, '# Verami Roadmap\n\n_No tasks yet._\n');
  console.log('roadmap: empty');
  process.exit(0);
}

const implemented = [];
const inProgress = [];
const planned = [];

for (const t of tasks) {
  const audit = t.audit?.status;
  const workflow = t.status;

  if (workflow === 'done' || audit === 'implemented') implemented.push(t);
  else if (workflow === 'in_progress' || audit === 'partial') inProgress.push(t);
  else planned.push(t);
}

const sortByPriority = arr =>
  arr.sort((a, b) => {
    const r = { high: 0, medium: 1, low: 2 };
    return (r[a.priority] ?? 9) - (r[b.priority] ?? 9);
  });

sortByPriority(implemented);
sortByPriority(inProgress);
sortByPriority(planned);

function render(items) {
  if (!items.length) return '- (none)';
  return items
    .map(t => {
      const issue = t.github_issue_url ? ` ([issue](${t.github_issue_url}))` : '';
      return `- **${t.feature}** (${t.priority})${issue}`;
    })
    .join('\n');
}

const md = `# Verami Product Roadmap\n\nGenerated: ${new Date().toString()}\n\n## Implemented\n${render(implemented)}\n\n## In Progress\n${render(inProgress)}\n\n## Planned\n${render(planned)}\n\n---\n\n### Snapshot\n- Total tasks: ${tasks.length}\n- Implemented: ${implemented.length}\n- In Progress: ${inProgress.length}\n- Planned: ${planned.length}\n- Updated at: ${nowIso()}\n`;

fs.writeFileSync(PATHS.roadmap, md);
console.log(`roadmap: total=${tasks.length} implemented=${implemented.length} in_progress=${inProgress.length} planned=${planned.length}`);
