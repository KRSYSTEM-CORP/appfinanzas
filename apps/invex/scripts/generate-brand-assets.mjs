import { createRequire } from "node:module";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const nextRequire = createRequire(require.resolve("next/package.json"));
const sharp = nextRequire("sharp");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const brand = path.join(root, "public", "brand");
const app = path.join(root, "app");
await mkdir(brand, { recursive: true });
const icon = await readFile(path.join(brand, "invex-icon.svg"));
const maskable = await readFile(path.join(brand, "invex-maskable.svg"));
const install = await readFile(path.join(brand, "invex-pwa.svg"));
const share = await readFile(path.join(brand, "invex-share.svg"));

async function png(svg, size) {
  return sharp(svg).resize(size, size).png().toBuffer();
}
for (const size of [192, 512]) {
  await writeFile(path.join(brand, `invex-icon-${size}.png`), await png(icon, size));
}
for (const size of [192, 512]) {
  await writeFile(path.join(brand, `invex-maskable-${size}.png`), await png(maskable, size));
}
// The full wordmark is used at every installation size. New URLs also
// allow devices to replace the previously cached single-letter icon.
await writeFile(path.join(brand, "invex-install.svg"), install);
for (const size of [192, 512]) {
  const image = await png(install, size);
  await writeFile(path.join(brand, `invex-install-${size}.png`), image);
  await writeFile(path.join(brand, `invex-pwa-${size}.png`), image);
}
await writeFile(path.join(app, "apple-icon4.png"), await png(install, 180));
const shareImage = await sharp(share).png().toBuffer();
await writeFile(path.join(brand, "invex-share.png"), shareImage);
await writeFile(path.join(brand, "invex-share-v2.png"), shareImage);

// Multi-resolution ICO with PNG-encoded images, supported by modern browsers.
const frames = await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await png(install, size) })));
const header = Buffer.alloc(6 + frames.length * 16);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(frames.length, 4);
let offset = header.length;
for (const [index, frame] of frames.entries()) {
  const at = 6 + index * 16;
  header[at] = frame.size;
  header[at + 1] = frame.size;
  header.writeUInt16LE(1, at + 4);
  header.writeUInt16LE(32, at + 6);
  header.writeUInt32LE(frame.data.length, at + 8);
  header.writeUInt32LE(offset, at + 12);
  offset += frame.data.length;
}
await writeFile(path.join(app, "favicon.ico"), Buffer.concat([header, ...frames.map((frame) => frame.data)]));
