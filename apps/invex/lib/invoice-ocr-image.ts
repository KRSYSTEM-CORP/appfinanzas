import sharp from "sharp";

const inputLimits = { limitInputPixels: 20_000_000 };

/** Re-read fine print in the upper portion of a scan at higher magnification. */
export async function invoiceHeaderImage(image: Buffer): Promise<Buffer | null> {
  const { width, height } = await sharp(image, inputLimits).metadata();
  if (!width || !height || width < 100 || height < 100) return null;
  const top = Math.floor(height * 0.10);
  const cropHeight = Math.floor(height * 0.30);
  const outputWidth = Math.min(width * 2, 5400, Math.floor(Math.sqrt(14_000_000 * width / cropHeight)));
  return sharp(image, inputLimits).extract({ left: 0, top, width, height: cropHeight })
    .resize({ width: outputWidth }).grayscale().normalize().sharpen().png().toBuffer();
}

export type OcrBox = { x0: number; y0: number; x1: number; y1: number };

/** Crop around a label detected in the enlarged header, using the original pixels. */
async function labelRegion(image: Buffer, header: Buffer, label: OcrBox, kind: "control" | "reference"): Promise<Buffer | null> {
  const [original, enlarged] = await Promise.all([
    sharp(image, inputLimits).metadata(),
    sharp(header, { limitInputPixels: 14_000_000 }).metadata(),
  ]);
  const { width, height } = original;
  if (!width || !height || !enlarged.width || !Object.values(label).every(Number.isFinite)) return null;
  const scale = enlarged.width / width;
  const wordHeight = Math.max(1, (label.y1 - label.y0) / scale);
  const headerTop = Math.floor(height * 0.10);
  const left = Math.max(0, Math.floor(label.x0 / scale - width * (kind === "control" ? 0.06 : 0.09)));
  const top = Math.max(0, Math.floor(headerTop + (kind === "control"
    ? label.y1 / scale + wordHeight * 0.5 : label.y0 / scale - wordHeight * 0.5)));
  const cropWidth = Math.min(width - left, Math.ceil(width * (kind === "control" ? 0.27 : 0.45)));
  const cropHeight = Math.min(height - top, Math.ceil(Math.max(wordHeight * (kind === "control" ? 5.5 : 8),
    height * (kind === "control" ? 0.025 : 0.07))));
  if (cropWidth < 10 || cropHeight < 10) return null;
  return sharp(image, inputLimits).extract({ left, top, width: cropWidth, height: cropHeight })
    .resize({ width: Math.min(3000, cropWidth * (kind === "control" ? 3 : 2)) })
    .grayscale().normalize().sharpen().png().toBuffer();
}

export const invoiceControlImage = (image: Buffer, header: Buffer, label: OcrBox) =>
  labelRegion(image, header, label, "control");
export const invoiceReferenceImage = (image: Buffer, header: Buffer, label: OcrBox) =>
  labelRegion(image, header, label, "reference");
