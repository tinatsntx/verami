// Import the original website assets. Run from any directory after npm install.
import sharp from 'sharp';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
const root = new URL('../../../', import.meta.url);
const assetRoot = new URL('apps/ios/Verami/Resources/Assets.xcassets/', root);
async function imageSet(name, svg, width) {
  const directory = new URL(`${name}.imageset/`, assetRoot);
  await mkdir(directory, { recursive: true });
  const images = [];
  for (const scale of [1, 2, 3]) {
    const filename = `${name}@${scale}x.png`;
    await sharp(svg, { density: 72 * scale }).resize(width * scale).png().toFile(new URL(filename, directory).pathname);
    images.push({ filename, idiom: 'universal', scale: `${scale}x` });
  }
  await writeFile(new URL('Contents.json', directory), JSON.stringify({ images, info: { author: 'xcode', version: 1 }, properties: { 'template-rendering-intent': 'original' } }, null, 2) + '\n');
}
await imageSet('VeramiMark', await readFile(new URL('landing/verami_logo_mark.svg', root)), 128);
// Use the site's existing icon unchanged, removing only its unused alpha channel for App Store packaging.
await sharp(await readFile(new URL('landing/verami_app_icon_1024.png', root))).removeAlpha().png()
  .toFile(new URL('AppIcon.appiconset/AppIcon.png', assetRoot).pathname);
const component = await readFile(new URL('apps/web/src/components/ConnectionArtwork.tsx', root), 'utf8');
const artwork = component.slice(component.indexOf('<svg '), component.indexOf('</svg>') + 6)
  .replace('className={className}', 'xmlns="http://www.w3.org/2000/svg" width="320" height="260"')
  .replaceAll('currentColor', '#6B5CFF').replaceAll('strokeWidth', 'stroke-width')
  .replaceAll('strokeDasharray', 'stroke-dasharray').replaceAll('strokeLinecap', 'stroke-linecap');
await imageSet('ConnectionArtwork', Buffer.from(artwork), 320);
console.log('Imported the original Verami mark, icon, and website connection artwork.');
