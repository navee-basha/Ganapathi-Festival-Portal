import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import type { Response } from 'express';
import { config } from '../config.js';
import { ApiError, notFound } from './errors.js';

/** Replace LocalStorage with a cloud version by implementing these two methods. */
export interface Storage {
  put(key: string, data: Buffer): Promise<void>;
  get(key: string): Promise<Readable>;
}
class LocalStorage implements Storage {
  private file(key: string) {
    if (!/^[a-f0-9-]{36}\.(jpg|png|pdf)$/.test(key)) throw notFound();
    return join(config.uploadDir, key);
  }
  async put(key: string, data: Buffer) { await mkdir(config.uploadDir, { recursive: true }); await writeFile(this.file(key), data, { flag: 'wx' }); }
  async get(key: string) { const f = this.file(key); await stat(f).catch(() => { throw notFound(); }); return createReadStream(f); }
}
export const storage: Storage = new LocalStorage();

/** Decides the type from the file's first bytes, never from its name or stated type. */
export function detectType(b: Buffer): { mime: string; ext: string } | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (b.subarray(0, 5).toString('latin1') === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  return null;
}

export async function saveUpload(file: Express.Multer.File | undefined, { photo = false } = {}) {
  if (!file) throw new ApiError(400, 'FILE_REQUIRED');
  const type = detectType(file.buffer);
  if (!type || (photo && type.ext === 'pdf')) throw new ApiError(415, photo ? 'PHOTO_TYPE' : 'FILE_TYPE');
  const key = `${randomUUID()}.${type.ext}`;
  await storage.put(key, file.buffer);
  const name = Buffer.from(file.originalname, 'latin1').toString('utf8').replace(/[^\p{L}\p{M}\p{N}._ -]/gu, '_').slice(-120);
  return { key, mime: type.mime, size: file.size, name };
}

export async function sendFile(res: Response, key: string | null | undefined, mime: string) {
  if (!key) throw notFound();
  const stream = await storage.get(key);
  res.set({ 'Content-Type': mime, 'Content-Disposition': 'inline', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}
