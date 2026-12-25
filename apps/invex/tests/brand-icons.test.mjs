import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const nextRequire = createRequire(require.resolve("next/package.json"));
const sharp = nextRequire("sharp");
const root = new URL("../", import.meta.url);
const read = (file) => readFile(new URL(file, root));

async function checkSafeArea(file, size) {
  const { data, info } = await sharp(await read(file)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.width, size);
  assert.equal(info.height, size);
  let dark = 0, blue = 0;
  let minX = size, minY = size, maxX = 0, maxY = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const offset = (y * size + x) * 4;
      const [r, g, b, a] = data.subarray(offset, offset + 4);
      assert.equal(a, 255, `${file} debe cubrir todo el fondo`);
      const isDark = r < 60 && g < 80 && b < 100;
      const isBlue = r < 70 && g < 130 && b > 140;
      if (!isDark && !isBlue) continue;
      if (isDark) dark++;
      if (isBlue) blue++;
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      assert.ok(Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) <= size * 0.4,
        `${file} contiene parte del logotipo fuera del círculo seguro`);
    }
  }
  assert.ok(dark > size * size * 0.015, `${file} debe contener INV en tinta`);
  assert.ok(blue > size * size * 0.01, `${file} debe contener EX en azul`);
  assert.ok(Math.abs((minX + maxX + 1) / 2 - size / 2) <= size * 0.015, `${file} debe quedar centrado`);
  assert.ok(Math.abs((minY + maxY + 1) / 2 - size / 2) <= size * 0.015, `${file} debe quedar centrado`);
}

test("los iconos conservan las cinco letras y las dos tintas originales", async () => {
  const svg = (await read("public/brand/invex-pwa-blue-v1.svg")).toString();
  const logo = (await read("public/brand/invex-logotipo.svg")).toString();
  const paths = (s) => [...s.matchAll(/<path\b[^>]*\/>/g)].map((match) => match[0]);
  assert.equal(paths(logo).length, 5);
  assert.deepEqual(paths(svg), paths(logo), "el icono debe usar el logotipo original completo");
  assert.equal((logo.match(/fill="#0e1c2b"/g) ?? []).length, 3);
  assert.equal((logo.match(/fill="#003bc1"/g) ?? []).length, 2);
  for (const size of [192, 512]) {
    const file = `public/brand/invex-pwa-blue-v1-${size}.png`;
    await checkSafeArea(file, size);
    const actual = await sharp(await read(file)).raw().toBuffer();
    const expected = await sharp(Buffer.from(svg)).resize(size, size).png().toBuffer();
    assert.deepEqual(actual, await sharp(expected).raw().toBuffer());
  }
  await checkSafeArea("app/apple-icon5.png", 180);
  const apple = await sharp(await read("app/apple-icon5.png")).raw().toBuffer();
  const expectedApple = await sharp(Buffer.from(svg)).resize(180, 180).png().toBuffer();
  assert.deepEqual(apple, await sharp(expectedApple).raw().toBuffer());
});

test("el manifiesto anuncia los iconos azules nuevos para any y maskable", async () => {
  const { default: manifest } = await import("../app/manifest.ts");
  const { icons, theme_color: themeColor } = manifest();
  assert.equal(themeColor, "#003bc1");
  for (const size of [192, 512]) {
    for (const purpose of ["any", "maskable"]) {
      assert.ok(icons.some((icon) =>
        icon.src === `/brand/invex-pwa-blue-v1-${size}.png` &&
        icon.sizes === `${size}x${size}` && icon.purpose === purpose));
    }
  }
});

test("el favicon incluye tres tamaños PNG válidos", async () => {
  const ico = await read("app/favicon.ico");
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
