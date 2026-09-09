const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const policy = require('../apps/web/src/content/privacyPolicy.json');
const escape = (s) => s.replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const article = `<article aria-labelledby="privacy-title" style="max-width:780px;margin:auto;font-size:16px;line-height:1.75;overflow-wrap:anywhere">
<h1 id="privacy-title">${escape(policy.title)}</h1><p><strong>Last updated:</strong> ${policy.updated}</p><p>${escape(policy.intro)}</p>
<nav aria-label="Privacy sections">${policy.sections.map(s=>`<a style="display:inline-block;margin:4px 16px 4px 0;padding:8px 0" href="#${s.id}">${escape(s.title)}</a>`).join('')}</nav>
${policy.sections.map(s=>`<section id="${s.id}"><h2 style="margin-top:32px;font-size:24px">${escape(s.title)}</h2>${s.paragraphs.map(p=>`<p>${escape(p)}</p>`).join('\n')}</section>`).join('\n')}
<nav aria-label="Privacy actions">${policy.links.map(l=>`<p><a href="${escape(l.href)}">${escape(l.label)}</a></p>`).join('')}</nav></article>`;
const landingPath = path.join(root, 'landing/privacy.html');
const landing = fs.readFileSync(landingPath, 'utf8').replace(/<main[\s\S]*?<\/main>/, `<main class="section"><div class="shell card">${article}</div></main>`);
const standalone = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${policy.title}</title><style>body{margin:0;padding:24px 16px;background:#fffaf7;color:#243247;font-family:system-ui,sans-serif}a{color:#713b58}p{margin:16px 0}section{scroll-margin-top:24px}</style></head><body>${article}</body></html>\n`;
const markdown = `# ${policy.title}\n\nLast updated: ${policy.updated}\n\n${policy.intro}\n\n${policy.sections.map(s=>`## ${s.title}\n\n${s.paragraphs.join('\n\n')}`).join('\n\n')}\n\n${policy.links.map(l=>`- [${l.label}](${l.href})`).join('\n')}\n`;
let failed = false;
for (const [file, contents] of [['landing/privacy.html', landing], ['apps/web/public/privacy.html', standalone], ['docs/privacy.md', markdown]]) {
  const target = path.join(root, file);
  if (process.argv.includes('--check')) {
    if (fs.readFileSync(target, 'utf8') !== contents) { console.error(`Privacy content is out of sync: ${file}`); failed = true; }
  } else fs.writeFileSync(target, contents);
}
if (failed) process.exitCode = 1;
