import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { HttpError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import { IMAGE_TYPES, sniff } from '../lib/uploads.js';
import { MEDIA_DIR } from '../catalogue/importer.js';

/**
 * sharp is loaded on first use, not at start-up: it is a native library, and if the host can't
 * load it (an old system library), only banner uploads stop working, never the whole app.
 */
let sharpLoad;
export function loadSharp() {
  sharpLoad ??= import('sharp').then(
    ({ default: sharp }) => {
      // Shared hosting caps threads per account; libvips otherwise starts one per CPU core.
      sharp.concurrency(1);
      sharp.cache(false);
      return sharp;
    },
    (err) => {
      logger.error({ err: err.message }, 'image library (sharp) could not load');
      sharpLoad = null; // try again next time
      throw new HttpError(
        503,
        'IMAGES_UNAVAILABLE',
        'Image uploads aren’t available on this server right now.',
      );
    },
  );
  return sharpLoad;
}

/**
 * Banner and flyer images are public, so they live in the media folder (served at /media with
 * a long cache; every upload gets a new name). Each upload is checked by its content, has
 * its metadata (EXIF, GPS) stripped, and is saved at two widths, web and mobile, as WebP
 * with a JPEG fallback.
 */
export const SIZES = { web: 1600, mobile: 900 };
const MAX_BYTES = 8_000_000;

const bad = (message) =>
  new HttpError(422, 'VALIDATION_ERROR', message, { fields: { image: message } });

export async function saveBannerImage(contentBase64) {
  const buf = Buffer.from(String(contentBase64 || ''), 'base64');
  if (!buf.length) throw bad('Choose an image.');
  if (buf.length > MAX_BYTES) throw bad('Images can be up to 8 MB.');
  const kind = sniff(buf);
  if (!kind || !IMAGE_TYPES.includes(kind.mime)) throw bad('Upload a JPG, PNG or WebP image.');

  const sharp = await loadSharp();
  let meta;
  try {
    meta = await sharp(buf).rotate().metadata();
  } catch {
    throw bad('That image couldn’t be read.');
  }
  if (!meta.width || !meta.height || meta.width < 300 || meta.height < 100)
    throw bad('Use an image at least 300 × 100 pixels.');
  if (meta.width * meta.height > 40_000_000) throw bad('That image is too large to process.');

  const id = crypto.randomUUID();
  const key = `banners/${id}`;
  const dir = path.join(MEDIA_DIR, key);
  await fs.mkdir(dir, { recursive: true });
  let out = null;
  try {
    for (const width of Object.values(SIZES)) {
      const base = sharp(buf)
        .rotate()
        .resize({ width, height: width * 2, fit: 'inside', withoutEnlargement: true });
      const info = await base
        .clone()
        .webp({ quality: 80 })
        .toFile(path.join(dir, `${width}.webp`));
      await base
        .clone()
        .flatten({ background: '#141414' })
        .jpeg({ quality: 82, mozjpeg: true })
        .toFile(path.join(dir, `${width}.jpg`));
      if (width === SIZES.web) out = { width: info.width, height: info.height };
    }
  } catch (err) {
    await fs.rm(dir, { recursive: true, force: true });
    throw err;
  }
  return { key, ...out };
}

/** Public URLs for a stored image key. */
export function imageUrls(key) {
  if (!key) return null;
  return {
    web: `/media/${key}/${SIZES.web}.webp`,
    mobile: `/media/${key}/${SIZES.mobile}.webp`,
    fallback: `/media/${key}/${SIZES.web}.jpg`,
    mobileFallback: `/media/${key}/${SIZES.mobile}.jpg`,
  };
}

/** Remove an image no banner uses any more. */
export async function removeBannerImage(key) {
  if (!/^banners\/[0-9a-f-]{36}$/.test(key || '')) return;
  await fs.rm(path.join(MEDIA_DIR, key), { recursive: true, force: true });
}

/**
 * Logos (partners, services): kept with their transparency, scaled to fit a box, saved as
 * PNG under a new name each time (the media folder is cached for days).
 */
const LOGO_BOX = { partners: [480, 240], services: [256, 256], gifts: [600, 600] };
export async function saveLogo(contentBase64, folder) {
  const buf = Buffer.from(String(contentBase64 || ''), 'base64');
  if (!buf.length) throw bad('Choose an image.');
  if (buf.length > 2_000_000) throw bad('Images can be up to 2 MB.');
  const kind = sniff(buf);
  if (!kind || !IMAGE_TYPES.includes(kind.mime)) throw bad('Upload a PNG, JPG or WebP image.');
  const sharp = await loadSharp();
  let meta;
  try {
    meta = await sharp(buf).metadata();
  } catch {
    throw bad('That image couldn’t be read.');
  }
  if (!meta.width || !meta.height || meta.width < 48 || meta.height < 48)
    throw bad('Use an image at least 48 × 48 pixels.');
  if (meta.width * meta.height > 25_000_000) throw bad('That image is too large to process.');
  const [w, h] = LOGO_BOX[folder];
  const key = `${folder}/${crypto.randomUUID()}.png`;
  await fs.mkdir(path.join(MEDIA_DIR, folder), { recursive: true });
  await sharp(buf)
    .rotate()
    .resize({ width: w, height: h, fit: 'inside', withoutEnlargement: true })
    .png({ compressionLevel: 9 })
    .toFile(path.join(MEDIA_DIR, key));
  return key;
}

/** Remove an uploaded logo (never a file the VTpass import copied). */
export async function removeLogo(key) {
  if (!/^(partners|services|gifts)\/[0-9a-f-]{36}\.png$/.test(key || '')) return;
  await fs.rm(path.join(MEDIA_DIR, key), { force: true });
}
