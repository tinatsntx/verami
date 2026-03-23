import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const ROOT = path.resolve(__dirname, '..');
export const REPO_ROOT = path.resolve(ROOT, '..');

export const PATHS = {
  inbox: path.join(ROOT, 'threads', 'inbox'),
  processed: path.join(ROOT, 'threads', 'processed'),
  tasks: path.join(ROOT, 'tasks', 'tasks.json'),
  status: path.join(ROOT, 'tasks', 'implementation_status.json'),
  report: path.join(ROOT, 'reports', 'implementation-status.md'),
  roadmap: path.join(ROOT, 'reports', 'roadmap.md'),
  runlog: path.join(ROOT, 'reports', 'latest-run.json')
};

export function ensureDir(p) {
  fs.mkdirSync(p, { recursive: true });
}

export function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJson(file, data) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

export function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 80) || 'item';
}

export function sha(input) {
  return crypto.createHash('sha256').update(String(input)).digest('hex');
}

export function nowIso() {
  return new Date().toISOString();
}

export function walkFiles(dir, opts = {}) {
  const out = [];
  const ignore = new Set(opts.ignore || []);

  function walk(d) {
    if (!fs.existsSync(d)) return;
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      const rel = path.relative(REPO_ROOT, full).replace(/\\/g, '/');
      if ([...ignore].some(x => rel.startsWith(x) || entry.name === x)) continue;
      if (entry.isDirectory()) walk(full);
      else out.push(full);
    }
  }

  walk(dir);
  return out;
}

export function markdownTable(headers, rows) {
  const h = `| ${headers.join(' | ')} |`;
  const sep = `| ${headers.map(() => '---').join(' | ')} |`;
  const body = rows.map(r => `| ${r.map(c => String(c ?? '').replace(/\n/g, ' ')).join(' | ')} |`);
  return [h, sep, ...body].join('\n');
}
