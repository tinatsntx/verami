# Email QA Checklist

- [ ] SPF single record at root; includes sendgrid.net
- [ ] DKIM CNAMEs resolve (s1/s2)
- [ ] Link/Tracking domain resolves (em#### host)
- [ ] DMARC TXT at _dmarc with p=none (will tighten later)
- [ ] Gmail “Send mail as” confirmed; test send passes dkim=pass, dmarc=pass
- [ ] /privacy live, /unsubscribe live (links in email footer)
- [ ] Business address in footer matches: 539 W. Commerce St #3769, Dallas, TX 75208
- [ ] Unsubscribe link uses %%unsubscribe%% or SendGrid substitution tag
