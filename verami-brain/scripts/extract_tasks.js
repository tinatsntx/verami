import fs from 'fs';
import path from 'path';
import {
  PATHS,
  ensureDir,
  readJson,
  writeJson,
  slugify,
  sha,
  nowIso
} from './_lib.js';

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
const MODEL = process.env.VERAMI_BRAIN_MODEL || 'gpt-5-mini';

ensureDir(PATHS.inbox);
ensureDir(PATHS.processed);
ensureDir(path.dirname(PATHS.tasks));

const existing = readJson(PATHS.tasks, []);
const existingById = new Map(existing.map(t => [t.id, t]));

const files = fs
  .readdirSync(PATHS.inbox)
  .filter(f => /\.(md|txt|json)$/i.test(f));

if (files.length === 0) {
  console.log('extract: no inbox files');
  process.exit(0);
}

async function llmExtract(text) {
  if (!OPENAI_API_KEY) return null;

  const prompt = `Extract implementation tasks for the Verami product from this thread text.
Return ONLY strict JSON array with objects:
[{"feature":"","description":"","priority":"low|medium|high","category":"product|growth|ops|security|engineering","affected_systems":[],"files_likely_needed":[]}]
Keep each task concise and implementation-oriented.`;

  const resp = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${OPENAI_API_KEY}`
    },
    body: JSON.stringify({
      model: MODEL,
      input: [
        { role: 'system', content: 'You extract software implementation tasks into valid JSON only.' },
        { role: 'user', content: `${prompt}\n\nTHREAD:\n${text}` }
      ],
      max_output_tokens: 3000
    })
  });

  if (!resp.ok) return null;
  const data = await resp.json();
  const out = data.output_text || '';
  try {
    const parsed = JSON.parse(out);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    const m = out.match(/\[[\s\S]*\]/);
    if (!m) return null;
    try {
      const parsed = JSON.parse(m[0]);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
}

function heuristicExtract(text) {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const tasks = [];

  const numbered = lines.filter(l => /^[-*]?\s*\d+[\).:-]/.test(l) || /^[-*]\s+/.test(l));
  for (const line of numbered.slice(0, 20)) {
    const clean = line.replace(/^[-*]?\s*\d+[\).:-]?\s*/, '').replace(/^[-*]\s*/, '');
    if (clean.length < 12) continue;
    tasks.push({
      feature: clean.slice(0, 100),
      description: clean,
      priority: 'medium',
      category: 'engineering',
      affected_systems: [],
      files_likely_needed: []
    });
  }

  if (tasks.length === 0) {
    tasks.push({
      feature: `Review thread: ${lines[0]?.slice(0, 80) || 'Untitled thread'}`,
      description: 'Manual review needed: could not auto-extract specific tasks from this thread.',
      priority: 'low',
      category: 'ops',
      affected_systems: [],
      files_likely_needed: []
    });
  }

  return tasks;
}

let added = 0;
let touchedFiles = 0;

for (const file of files) {
  const full = path.join(PATHS.inbox, file);
  const text = fs.readFileSync(full, 'utf8');

  let extracted = null;
  try {
    extracted = await llmExtract(text);
  } catch {
    extracted = null;
  }
  if (!extracted) extracted = heuristicExtract(text);

  const sourceId = sha(file + text.slice(0, 5000)).slice(0, 16);

  for (const raw of extracted) {
    const feature = String(raw.feature || raw.title || '').trim();
    if (!feature) continue;
    const id = sha(`${sourceId}:${feature.toLowerCase()}`).slice(0, 20);

    const task = {
      id,
      feature,
      description: String(raw.description || '').trim() || feature,
      priority: ['low', 'medium', 'high'].includes(raw.priority) ? raw.priority : 'medium',
      category: raw.category || 'engineering',
      affected_systems: Array.isArray(raw.affected_systems) ? raw.affected_systems : [],
      files_likely_needed: Array.isArray(raw.files_likely_needed) ? raw.files_likely_needed : [],
      status: existingById.get(id)?.status || 'planned',
      source_thread_file: file,
      source_thread_id: sourceId,
      github_issue_url: existingById.get(id)?.github_issue_url || null,
      created_at: existingById.get(id)?.created_at || nowIso(),
      updated_at: nowIso()
    };

    if (!existingById.has(id)) {
      existing.push(task);
      existingById.set(id, task);
      added += 1;
    } else {
      const prev = existingById.get(id);
      Object.assign(prev, task, { created_at: prev.created_at });
    }
  }

  const movedName = `${new Date().toISOString().slice(0, 10)}-${slugify(file)}.md`;
  fs.renameSync(full, path.join(PATHS.processed, movedName));
  touchedFiles += 1;
}

writeJson(PATHS.tasks, existing);
console.log(`extract: processed_files=${touchedFiles} tasks_added=${added} total_tasks=${existing.length}`);
