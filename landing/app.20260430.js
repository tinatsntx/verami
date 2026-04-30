const APP_ORIGIN = "https://intake.verami.app";

const links = {
  launch: `${APP_ORIGIN}/launch-gate`,
  waitlist: `${APP_ORIGIN}/waitlist`,
  login: `${APP_ORIGIN}/login?callbackUrl=%2Fdashboard`
};

for (const el of document.querySelectorAll('[data-cta="launch"]')) el.href = links.launch;
for (const el of document.querySelectorAll('[data-cta="waitlist"]')) el.href = links.waitlist;
for (const el of document.querySelectorAll('[data-cta="login"]')) el.href = links.login;

const year = document.getElementById('year');
if (year) year.textContent = String(new Date().getFullYear());
