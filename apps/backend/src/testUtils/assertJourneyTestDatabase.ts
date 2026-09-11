/** Allow only the dedicated laptop database or this repository's ephemeral CI service. */
export function assertJourneyTestDatabase() {
  const url = new URL(process.env.DATABASE_URL || 'postgresql://invalid/invalid');
  const loopback = ['localhost', '127.0.0.1'].includes(url.hostname);
  const laptop = loopback && url.pathname === '/verami_test';
  const githubService = process.env.GITHUB_ACTIONS === 'true' && process.env.CI === 'true' && loopback && url.port === '5432' && url.pathname === '/duet' && url.username === 'postgres';
  if (!laptop && !githubService) throw new Error('A dedicated local test database or the isolated GitHub Actions Postgres service is required.');
}
