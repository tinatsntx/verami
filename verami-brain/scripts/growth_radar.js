import fs from 'fs';
import path from 'path';
import { PATHS, ensureDir, nowIso } from './_lib.js';

const subs = ['vibecoding', 'startups', 'entrepreneur', 'OnlineDating', 'Tinder', 'Bumble'];
const growthKeywords = [
  'launch', 'users', 'retention', 'conversion', 'waitlist', 'influencer',
  'viral', 'monetization', 'subscription', 'paid', 'acquisition', 'growth'
];

async function pull(sub) {
  const u = `https://www.reddit.com/r/${sub}/hot.json?limit=25`;
  const r = await fetch(u, { headers: { 'User-Agent': 'verami-growth-radar/0.1' } });
  if (!r.ok) return [];
  const j = await r.json();
  return (j.data?.children || []).map(c => c.data).map(d => ({
    subreddit: sub,
    title: d.title,
    score: d.score,
    comments: d.num_comments,
    url: `https://reddit.com${d.permalink}`
  }));
}

const all = [];
for (const s of subs) {
  try {
    all.push(...await pull(s));
  } catch {
    // Ignore transient subreddit/network failures and continue scanning remaining sources.
  }
}

const opportunities = all.filter(p => growthKeywords.some(k => p.title.toLowerCase().includes(k)));

ensureDir(PATHS.inbox);
const date = new Date().toISOString().slice(0, 10);
const out = path.join(PATHS.inbox, `${date}-growth-radar.md`);

const body = [
  '# Verami Growth Radar',
  '',
  `Generated: ${nowIso()}`,
  `Signals scanned: ${all.length}`,
  `Opportunity hits: ${opportunities.length}`,
  '',
  '## Growth opportunities to review',
  ...opportunities.slice(0, 25).map((o, i) => `${i + 1}. [${o.title}](${o.url}) — r/${o.subreddit} (score ${o.score}, comments ${o.comments})`),
  '',
  '## Suggested routing',
  '- Mark top 3 as potential marketing experiments',
  '- Convert top 2 to GitHub issues with label `growth`',
  '- Add to weekly roadmap review'
].join('\n');

fs.writeFileSync(out, body);
console.log(`growth-radar: scanned=${all.length} hits=${opportunities.length} file=${path.basename(out)}`);
