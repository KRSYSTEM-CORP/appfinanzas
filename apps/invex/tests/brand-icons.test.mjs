import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const nextRequire = createRequire(require.resolve("next/package.json"));
const sharp = nextRequire("sharp");
const root = new URL("../", import.meta.url);

async function checkSafeArea(file, size, opaque) {
  const { data, info } = await sharp(await readFile(new URL(file, root)))
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.width, size);
  assert.equal(info.height, size);
  let white = 0;
  let minX = size, minY = size, maxX = 0, maxY = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const offset = (y * size + x) * 4;
      if (opaque) assert.equal(data[offset + 3], 255, `${file} debe cubrir todo el fondo`);
      if (data[offset] < 220 || data[offset + 1] < 220 || data[offset + 2] < 220 || data[offset + 3] < 220) continue;
      white++;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      assert.ok(Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) <= size * 0.4,
        `${file} contiene parte del logotipo fuera del círculo seguro`);
    }
  }
  assert.ok(white > size * size * 0.025, `${file} debe contener el logotipo`);
  assert.ok(Math.abs((minX + maxX + 1) / 2 - size / 2) <= size * 0.015, `${file} debe quedar centrado`);
  assert.ok(Math.abs((minY + maxY + 1) / 2 - size / 2) <= size * 0.015, `${file} debe quedar centrado`);
}

test("los iconos de instalación muestran el logotipo completo y respetan el círculo seguro", async () => {
  const svg = await readFile(new URL("public/brand/invex-pwa.svg", root), "utf8");
  assert.equal((svg.match(/<path\b/g) ?? []).length, 5, "deben aparecer las cinco letras de INVEX");
  assert.match(svg, /fill="#433ddd"/);
  for (const size of [192, 512]) {
    const file = `public/brand/invex-pwa-${size}.png`;
    await checkSafeArea(file, size, true);
    const actual = await sharp(await readFile(new URL(file, root))).raw().toBuffer();
    const expected = await sharp(Buffer.from(svg)).resize(size, size).raw().toBuffer();
    assert.deepEqual(actual, expected, "el PNG debe conservar el logotipo vectorial completo");
  }
  await checkSafeArea("app/apple-icon4.png", 180, true);
  const apple = await sharp(await readFile(new URL("app/apple-icon4.png", root))).raw().toBuffer();
  const expectedApple = await sharp(Buffer.from(svg)).resize(180, 180).raw().toBuffer();
  assert.deepEqual(apple, expectedApple);
});

test("el manifiesto anuncia recursos nuevos para any y maskable", async () => {
  const { default: manifest } = await import("../app/manifest.ts");
  const icons = manifest().icons;
  for (const size of [192, 512]) {
    for (const purpose of ["any", "maskable"]) {
      assert.ok(icons.some((icon) =>
        icon.src === `/brand/invex-pwa-${size}.png` &&
        icon.sizes === `${size}x${size}` && icon.purpose === purpose));
    }
  }
});

test("el favicon incluye tres tamaños PNG válidos", async () => {
  const ico = await readFile(new URL("app/favicon.ico", root));
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 3);
  for (const [index, size] of [16, 32, 48].entries()) {
    const entry = 6 + index * 16;
    assert.equal(ico[entry], size);
    assert.equal(ico[entry + 1], size);
    const length = ico.readUInt32LE(entry + 8);
    const offset = ico.readUInt32LE(entry + 12);
    const metadata = await sharp(ico.subarray(offset, offset + length)).metadata();
    assert.equal(metadata.width, size);
    assert.equal(metadata.height, size);
  }
});
