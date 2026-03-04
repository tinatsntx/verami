import fs from 'fs';
import path from 'path';
import { PATHS, ensureDir, nowIso } from './_lib.js';

const subs = ['dating', 'Tinder', 'Bumble', 'HingeApp', 'OnlineDating', 'startups', 'Artificial'];
const keywords = [
  'wish', 'feature', 'safety', 'verify', 'ghost', 'match', 'compatibility',
  'messaging', 'date idea', 'concierge', 'burnout', 'subscription'
];

async function fetchSubreddit(sub) {
  const url = `https://www.reddit.com/r/${sub}/top.json?t=day&limit=20`;
  const res = await fetch(url, { headers: { 'User-Agent': 'verami-brain/0.1' } });
  if (!res.ok) return [];
  const json = await res.json();
  return (json.data?.children || []).map(c => c.data).map(d => ({
    subreddit: sub,
    title: d.title,
    score: d.score,
    comments: d.num_comments,
    url: `https://reddit.com${d.permalink}`,
    created: new Date(d.created_utc * 1000).toISOString()
  }));
}

const all = [];
for (const s of subs) {
  try {
    const rows = await fetchSubreddit(s);
    all.push(...rows);
  } catch {
    // Ignore transient subreddit/network failures and continue scanning remaining sources.
  }
}

const hits = all.filter(p => {
  const text = `${p.title}`.toLowerCase();
  return keywords.some(k => text.includes(k));
});

ensureDir(PATHS.inbox);
const date = new Date().toISOString().slice(0, 10);
const out = path.join(PATHS.inbox, `${date}-idea-radar.md`);

const lines = [
  '# Verami Idea Radar',
  '',
  `Generated: ${nowIso()}`,
  '',
  `Signals scanned: ${all.length}`,
  `Relevant hits: ${hits.length}`,
  '',
  '## Candidate opportunities',
  ...hits.slice(0, 25).map((h, i) => `${i + 1}. [${h.title}](${h.url}) — r/${h.subreddit} (score ${h.score}, comments ${h.comments})`),
  '',
  '## Note',
  'Thread-sync pipeline will extract implementation tasks from this file.'
];

fs.writeFileSync(out, lines.join('\n'));
console.log(`idea-radar: scanned=${all.length} hits=${hits.length} file=${path.basename(out)}`);
