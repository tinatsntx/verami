const APP_ORIGIN = 'https://intake.verami.app';

const legacyCanonicalPaths = new Map([
  ['/index.html', '/'],
  ['/how-it-works.html', '/how-it-works'],
  ['/how-it-works_v4.html', '/how-it-works'],
  ['/safety.html', '/safety'],
  ['/safety_v4.html', '/safety'],
  ['/faq.html', '/faq'],
  ['/faq_v4.html', '/faq'],
  ['/privacy.html', '/privacy'],
  ['/terms.html', '/terms'],
  ['/articles/index.html', '/articles/'],
  [
    '/articles/a-fake-profile-can-go-viral-trust-still-cant-be-faked/index.html',
    '/articles/a-fake-profile-can-go-viral-trust-still-cant-be-faked/',
  ],
  ['/articles/clear-is-the-new-chemistry/index.html', '/articles/clear-is-the-new-chemistry/'],
  [
    '/articles/why-your-next-serious-match-might-start-in-the-group-chat/index.html',
    '/articles/why-your-next-serious-match-might-start-in-the-group-chat/',
  ],
]);

const canonicalPath = legacyCanonicalPaths.get(window.location.pathname);
if (canonicalPath) {
  window.location.replace(`${canonicalPath}${window.location.search}${window.location.hash}`);
}

const links = {
  launch: `${APP_ORIGIN}/launch-gate`,
  waitlist: `${APP_ORIGIN}/waitlist`,
  login: `${APP_ORIGIN}/login?callbackUrl=%2Fdashboard`,
};

for (const el of document.querySelectorAll('[data-cta="launch"]')) el.href = links.launch;
for (const el of document.querySelectorAll('[data-cta="waitlist"]')) el.href = links.waitlist;
for (const el of document.querySelectorAll('[data-cta="login"]')) el.href = links.login;

const year = document.getElementById('year');
if (year) year.textContent = String(new Date().getFullYear());
