import { createRequire } from "node:module";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const require = createRequire(import.meta.url);
const nextRequire = createRequire(require.resolve("next/package.json"));
const sharp = nextRequire("sharp");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const brand = path.join(root, "public", "brand");
const app = path.join(root, "app");
const logo = await readFile(path.join(brand, "invex-logotipo.svg"), "utf8");
const paths = [...logo.matchAll(/<path\b[^>]*\/>/g)].map((match) => match[0]).join("\n    ");
if ((paths.match(/<path\b/g) ?? []).length !== 5) throw new Error("El logotipo debe contener las cinco letras.");

const iconSvg = (rounded = false) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512" role="img" aria-label="INVEX">
  <title>INVEX</title>
  <rect width="512" height="512"${rounded ? ' rx="112"' : ""} fill="#ffffff"/>
  <g transform="translate(55.35 308.14) scale(148)">
    ${paths}
  </g>
</svg>
`;

const share = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <title>Invex · Inventario y movimientos</title>
  <rect width="1200" height="630" fill="#ffffff"/>
  <circle cx="1110" cy="95" r="270" fill="#e8f0ff"/>
  <circle cx="1110" cy="95" r="194" fill="none" stroke="#bdd0fa" stroke-width="2"/>
  <circle cx="1110" cy="95" r="130" fill="none" stroke="#bdd0fa" stroke-width="2"/>
  <g transform="translate(74.75 357.6) scale(245)">
    ${paths}
  </g>
  <text x="90" y="435" fill="#0e1c2b" font-family="Arial, sans-serif" font-size="38" font-weight="700">Inventario y movimientos</text>
  <text x="90" y="502" fill="#003bc1" font-family="Arial, sans-serif" font-size="25">Invex · KR System</text>
</svg>
`;

async function png(svg, size) {
  return sharp(Buffer.from(svg)).resize(size, size).png().toBuffer();
}
const install = iconSvg();
for (const name of ["invex-pwa-blue-v1.svg", "invex-pwa.svg", "invex-install.svg", "invex-maskable.svg"]) {
  await writeFile(path.join(brand, name), install);
}
await writeFile(path.join(brand, "invex-icon.svg"), iconSvg(true));
await writeFile(path.join(brand, "invex-share.svg"), share);
for (const size of [192, 512]) {
  const image = await png(install, size);
  await writeFile(path.join(brand, `invex-icon-${size}.png`), await png(iconSvg(true), size));
  for (const prefix of ["invex-maskable", "invex-install", "invex-pwa", "invex-pwa-blue-v1"]) {
    await writeFile(path.join(brand, `${prefix}-${size}.png`), image);
  }
}
await writeFile(path.join(app, "apple-icon5.png"), await png(install, 180));
const shareImage = await sharp(Buffer.from(share)).png().toBuffer();
for (const name of ["invex-share.png", "invex-share-v2.png", "invex-share-v3.png"]) {
  await writeFile(path.join(brand, name), shareImage);
}

// El icono ICO contiene las tres resoluciones en formato PNG.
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
