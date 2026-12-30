/** Validate the container and bound spatial extents before starting the decoder. */
export function isHeicFile(bytes: Uint8Array): boolean {
  if (bytes.length < 36) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end));
  if (ascii(4, 8) !== "ftyp") return false;
  const size = view.getUint32(0);
  if (size < 16 || size > bytes.length || size > 4096 || size % 4 !== 0) return false;
  if (!["heic", "heix", "hevc", "hevx", "mif1", "msf1"].includes(ascii(8, 12))) return false;
  let extents = 0;
  for (let i = size; i + 16 <= bytes.length; i++) {
    if (bytes[i] !== 0x69 || bytes[i + 1] !== 0x73 || bytes[i + 2] !== 0x70 || bytes[i + 3] !== 0x65) continue;
    if (i < 4 || view.getUint32(i - 4) !== 20) continue;
    const width = view.getUint32(i + 8), height = view.getUint32(i + 12);
    if (++extents > 64 || !width || !height || width > 10000 || height > 10000 || width * height > 32_000_000) return false;
  }
  return extents > 0;
}
