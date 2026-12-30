/* eslint-disable @typescript-eslint/no-require-imports -- Node worker loaded as CommonJS. */
// Decode untrusted HEIC in a disposable worker, with dimensions checked before pixel allocation.
const decode = require("heic-decode");
const { createCanvas, ImageData } = require("@napi-rs/canvas");

process.once("message", async (workerData) => {
  let images;
  try {
    images = await decode.all({ buffer: Buffer.from(workerData) });
    const first = images[0];
    if (!first || !Number.isSafeInteger(first.width) || !Number.isSafeInteger(first.height) ||
        first.width < 1 || first.height < 1 || first.width > 10000 || first.height > 10000 ||
        first.width * first.height > 32_000_000) throw new Error("dimensions");
    const { data, width, height } = await first.decode();
    const original = createCanvas(width, height);
    original.getContext("2d").putImageData(new ImageData(data, width, height), 0, 0);
    const scale = Math.min(1, 3600 / Math.max(width, height));
    const canvas = createCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(original, 0, 0, canvas.width, canvas.height);
    let jpeg = canvas.toBuffer("image/jpeg", 96);
    for (const quality of [92, 88, 84]) {
      if (jpeg.length <= 8 * 1024 * 1024) break;
      jpeg = canvas.toBuffer("image/jpeg", quality);
    }
    if (jpeg.length > 8 * 1024 * 1024) throw new Error("size");
    if (process.send) process.send({ jpeg });
  } catch {
    if (process.send) process.send({ error: true });
  } finally {
    if (images) images.dispose();
  }
});
