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

test("los iconos de instalación conservan el logotipo en el círculo seguro", async () => {
  for (const size of [192, 512]) {
    await checkSafeArea(`public/brand/invex-icon-${size}.png`, size, false);
    await checkSafeArea(`public/brand/invex-maskable-${size}.png`, size, true);
  }
  await checkSafeArea("app/apple-icon2.png", 180, true);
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
