import { decode } from 'blurhash';

/**
 * blurhash → tiny BMP data URL for next/image `placeholder="blur"`.
 * Pure JS (no canvas / sharp), so it is safe in any server runtime.
 */
export function blurhashToDataURL(
  hash: string | null | undefined,
  width = 16,
  height = 16,
): string | undefined {
  if (!hash || hash.length < 6) return undefined;
  try {
    const pixels = decode(hash, width, height); // RGBA
    const rowSize = Math.ceil((width * 3) / 4) * 4;
    const dataSize = rowSize * height;
    const buffer = Buffer.alloc(54 + dataSize);
    buffer.write('BM', 0, 'ascii');
    buffer.writeUInt32LE(54 + dataSize, 2);
    buffer.writeUInt32LE(54, 10);
    buffer.writeUInt32LE(40, 14);
    buffer.writeInt32LE(width, 18);
    buffer.writeInt32LE(-height, 22); // top-down
    buffer.writeUInt16LE(1, 26);
    buffer.writeUInt16LE(24, 28);
    buffer.writeUInt32LE(dataSize, 34);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const src = (y * width + x) * 4;
        const dst = 54 + y * rowSize + x * 3;
        buffer[dst] = pixels[src + 2]!; // B
        buffer[dst + 1] = pixels[src + 1]!; // G
        buffer[dst + 2] = pixels[src]!; // R
      }
    }
    return `data:image/bmp;base64,${buffer.toString('base64')}`;
  } catch {
    return undefined;
  }
}
