const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');

function listTree(dir, prefix = '') {
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const suffix = entry.isDirectory() ? '/' : '';
    console.log(`${prefix}${entry.name}${suffix}`);
    if (entry.isDirectory()) {
      listTree(path.join(dir, entry.name), `${prefix}  `);
    }
  }
}

console.log('--- DIST TREE ---');
if (!fs.existsSync(distDir)) {
  console.error(`dist directory missing at ${distDir}`);
  process.exit(2);
}

listTree(distDir);

const serverEntry = path.join(distDir, 'server.js');
if (!fs.existsSync(serverEntry)) {
  console.error('BUILD OK BUT dist/server.js MISSING');
  process.exit(2);
}
