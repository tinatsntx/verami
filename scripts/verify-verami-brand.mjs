import { strict as assert } from "node:assert";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const landing = join(root, "landing");
const web = join(root, "apps/web");
const release = "brand-2026-11";
const webRelease = `media/verami/${release}`;
const read = (dir, file) => readFileSync(join(dir, file));
const text = (dir, file) => read(dir, file).toString("utf8");

const dimensions = (buf) => {
  assert.equal(buf.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
};

const approvedFiles = [
  "apple-touch-icon-180.png",
  "favicon.ico",
  "verami-favicon-16.png",
  "verami-favicon-16.svg",
  "verami-favicon-32.png",
  "verami-favicon-48.png",
  "verami-icon-flat-1024.png",
  "verami-icon-flat-512.png",
  "verami-icon-flat.svg",
  "verami-wordmark-reverse.svg",
  "verami-wordmark.svg",
];

for (const file of approvedFiles) {
  assert.deepEqual(read(landing, `${release}/${file}`), read(web, `public/${webRelease}/${file}`), file);
}
for (const [file, size] of [
  ["apple-touch-icon-180.png", 180],
  ["verami-favicon-16.png", 16],
  ["verami-favicon-32.png", 32],
  ["verami-favicon-48.png", 48],
  ["verami-icon-flat-512.png", 512],
  ["verami-icon-flat-1024.png", 1024],
]) {
  assert.deepEqual(dimensions(read(landing, `${release}/${file}`)), [size, size], file);
}
assert.deepEqual(dimensions(read(landing, `${release}/social-preview.png`)), [1200, 630]);
assert.deepEqual(dimensions(read(root, "marketing/linkedin/verami_linkedin_cover_1128x191.png")), [1128, 191]);
assert.equal(dimensions(read(landing, `${release}/verami-wordmark.png`))[0], 640);

function htmlUnder(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? htmlUnder(join(dir, entry.name)) : entry.name.endsWith(".html") ? [join(dir, entry.name)] : [],
  );
}

const legacy = /(?:favicon_(?:32|48)\.png|verami_logo_(?:horizontal|mark(?:_coral_spark)?)\.svg|verami_mark_primary_500\.png|verami_app_icon_1024\.png|verami_og_1200x630\.png)/;
const landingHtml = htmlUnder(landing);
for (const file of landingHtml) {
  const html = readFileSync(file, "utf8");
  assert.doesNotMatch(html, legacy, file);
  for (const match of html.matchAll(new RegExp(`/${release}/([a-z0-9.-]+)`, "g"))) {
    assert(read(landing, `${release}/${match[1]}`).length > 0, `${file}: ${match[1]}`);
  }
}
assert.match(text(landing, "index.html"), /brand-2026-11\/verami-wordmark\.svg/);
assert.match(text(landing, "index.html"), /property="og:image" content="https:\/\/www\.verami\.app\/brand-2026-11\/social-preview\.png"/);
assert.match(text(web, "index.html"), /sizes="180x180" href="\/media\/verami\/brand-2026-11\/apple-touch-icon-180\.png"/);
const manifest = JSON.parse(text(web, "public/manifest.webmanifest"));
assert.deepEqual(dimensions(read(web, `public/${webRelease}/verami-icon-flat-192.png`)), [192, 192]);
assert.equal(manifest.theme_color, "#46273F");
assert.equal(manifest.background_color, "#FEFAF1");
assert.deepEqual(manifest.icons.map((icon) => icon.sizes), ["192x192", "512x512", "1024x1024"]);
for (const icon of manifest.icons) {
  assert(icon.src.startsWith(`/${webRelease}/`));
  assert.equal(icon.purpose, "any");
  assert(read(web, `public${icon.src}`).length > 0);
}

const mobile = join(root, "apps/mobile");
const config = JSON.parse(text(mobile, "app.json"));
assert.deepEqual(read(mobile, config.expo.icon), read(landing, `${release}/verami-icon-flat-1024.png`));
console.log(`Verami brand: ${approvedFiles.length} matching approved assets, ${landingHtml.length} landing pages, web manifest, mobile icon and marketing image dimensions checked.`);
