import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { HttpError } from './errors.js';
import { sha256 } from './crypto.js';

/**
 * Private uploads (KYC documents, ticket attachments, avatars). Files are stored outside the
 * web root under UPLOADS_DIR with random names, and only served through authorised routes.
 * The type comes from the file's magic bytes, never from its name or the client.
 */
export const UPLOADS_ROOT = path.resolve(env.UPLOADS_DIR);

const SIGNATURES = [
  { mime: 'image/jpeg', ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  {
    mime: 'image/png',
    ext: 'png',
    test: (b) =>
      b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  {
    mime: 'image/webp',
    ext: 'webp',
    test: (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
  },
  { mime: 'application/pdf', ext: 'pdf', test: (b) => b.toString('latin1', 0, 5) === '%PDF-' },
];

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const DOC_TYPES = [...IMAGE_TYPES, 'application/pdf'];

export function sniff(buf) {
  return SIGNATURES.find((s) => buf.length >= 12 && s.test(buf)) || null;
}

const bad = (field, message) =>
  new HttpError(422, 'VALIDATION_ERROR', message, { fields: { [field]: message } });

/**
 * Validate and store a base64 upload.
 * @returns {Promise<{ id, public_id, mime, size, original_name }>}
 */
export async function saveUpload(
  db,
  {
    ownerId,
    purpose,
    fileName,
    contentBase64,
    allowed = DOC_TYPES,
    maxBytes = 5_000_000,
    field = 'file',
  },
) {
  if (!contentBase64) throw bad(field, 'Choose a file.');
  const buf = Buffer.from(String(contentBase64), 'base64');
  if (!buf.length) throw bad(field, 'That file is empty.');
  if (buf.length > maxBytes)
    throw bad(field, `Files can be up to ${Math.round(maxBytes / 1_000_000)} MB.`);
  const kind = sniff(buf);
  if (!kind || !allowed.includes(kind.mime))
    throw bad(
      field,
      allowed.includes('application/pdf')
        ? 'Upload a JPG, PNG, WebP or PDF file.'
        : 'Upload a JPG, PNG or WebP image.',
    );
  const publicId = crypto.randomUUID();
  const now = new Date();
  const rel = path.join(
    purpose,
    String(now.getUTCFullYear()),
    String(now.getUTCMonth() + 1).padStart(2, '0'),
    `${publicId}.${kind.ext}`,
  );
  const abs = path.join(UPLOADS_ROOT, rel);
  await fs.mkdir(path.dirname(abs), { recursive: true, mode: 0o700 });
  await fs.writeFile(abs, buf, { mode: 0o600 });
  const name =
    String(fileName || `upload.${kind.ext}`)
      .replace(/[^\w.\- ]+/g, '_')
      .slice(0, 150) || `upload.${kind.ext}`;
  const [id] = await db('uploads').insert({
    public_id: publicId,
    owner_id: ownerId,
    purpose,
    original_name: name,
    mime: kind.mime,
    size: buf.length,
    path: rel,
    sha256: sha256(buf.toString('base64')),
  });
  return { id, public_id: publicId, mime: kind.mime, size: buf.length, original_name: name };
}

/** Send an upload as a download/inline file. The caller has already checked access. */
export async function sendUpload(res, row, { inline = true } = {}) {
  const abs = path.resolve(UPLOADS_ROOT, row.path);
  if (!abs.startsWith(UPLOADS_ROOT + path.sep))
    throw new HttpError(404, 'NOT_FOUND', 'File not found.');
  const data = await fs.readFile(abs).catch(() => null);
  if (!data) throw new HttpError(404, 'NOT_FOUND', 'File not found.');
  res
    .set({
      'Content-Type': row.mime,
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${row.original_name.replace(/"/g, '')}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
    })
    .send(data);
}

export async function removeUpload(db, row) {
  if (!row) return;
  await fs.rm(path.resolve(UPLOADS_ROOT, row.path), { force: true });
  await db('uploads').where({ id: row.id }).del();
}
