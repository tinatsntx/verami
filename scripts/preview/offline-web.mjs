// Existing Playwright suites supply their own API mocks. The companion config
// blocks all unmocked external traffic through a dead local proxy.
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
const appRoot = fileURLToPath(new URL('../../apps/web/', import.meta.url));
for (const key of Object.keys(process.env)) if (key.startsWith('VITE_')) delete process.env[key];
process.chdir(appRoot);
const server = await createServer({ root: appRoot, envDir: false, server: { host: '127.0.0.1', port: 5173, strictPort: true } });
await server.listen();
process.on('SIGINT', async () => { await server.close(); process.exit(); });
