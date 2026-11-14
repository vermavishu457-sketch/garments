import 'server-only';

import { encode } from 'blurhash';
import sharp from 'sharp';

export type ProcessedImage = {
  bytes: Uint8Array;
  width: number;
  height: number;
  blurhash: string | null;
};

const MAX_EDGE = 2400;

/**
 * Normalise an uploaded photo ONCE, at upload time:
 *   · auto-rotate from EXIF (phone photos), strip metadata (sharp drops it by default)
 *   · cap the long edge at 2400 px — more than any layout needs at 2× density
 *   · encode WebP q82 as the stored "master"
 *
 * Responsive AVIF / WebP variants are NOT generated here: next/image does that per
 * request (`formats: ['image/avif', 'image/webp']` + `sizes`) and caches the result
 * at the edge, so one master per image is enough.
 */
export async function processImage(input: Uint8Array): Promise<ProcessedImage> {
  const { data, info } = await sharp(input, { failOn: 'error' })
    .rotate()
    .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82, effort: 4 })
    .toBuffer({ resolveWithObject: true });

  return {
    bytes: new Uint8Array(data),
    width: info.width,
    height: info.height,
    blurhash: await computeBlurhash(data),
  };
}

/** blurhash from a 32 px RGBA thumbnail (a few ms; the hash is ~30 characters). */
export async function computeBlurhash(image: Uint8Array): Promise<string | null> {
  try {
    const { data, info } = await sharp(image)
      .resize(32, 32, { fit: 'inside' })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    return encode(new Uint8ClampedArray(data), info.width, info.height, 4, 3);
  } catch {
    return null; // a missing placeholder must never fail an upload
  }
}
