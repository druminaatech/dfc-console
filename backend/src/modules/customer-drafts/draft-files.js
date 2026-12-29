import { S3Client, PutObjectCommand, GetObjectCommand, CopyObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'crypto';
import path from 'path';
import fs from 'fs';
import config from '../../config/env.js';
import { logger } from '../../utils/logger.js';

// S3 client — only initialise when a real key is present (not the placeholder)
const isRealS3Key = (k) => k && !k.startsWith('your_') && k.length > 10;
const s3 = isRealS3Key(config.s3.accessKey)
  ? new S3Client({
      region: config.s3.region,
      endpoint: config.s3.endpoint !== 'https://s3.amazonaws.com' ? config.s3.endpoint : undefined,
      credentials: { accessKeyId: config.s3.accessKey, secretAccessKey: config.s3.secretKey },
    })
  : null;

// Local uploads root (used when S3 is not configured)
const LOCAL_UPLOADS = path.resolve('uploads');

/** customers/<customerNo>/<sub>/<original-name>-<id8>.ext — readable in the S3 console, one folder per customer. */
export const customerFileKey = (customerNo, sub, originalName) => {
  const ext = path.extname(originalName).toLowerCase();
  const base = path.basename(originalName, ext).replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 40) || 'file';
  return `customers/${customerNo}/${sub}/${base}-${randomUUID().slice(0, 8)}${ext}`;
};

export const uploadToS3 = async (buffer, key, mimeType) => {
  if (s3) {
    await s3.send(
      new PutObjectCommand({ Bucket: config.s3.bucket, Key: key, Body: buffer, ContentType: mimeType, ServerSideEncryption: 'AES256' })
    );
    return key;
  }
  // ── Local-disk fallback ──────────────────────────────────────────────────
  const dest = path.join(LOCAL_UPLOADS, key);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buffer);
  return key;
};

export const getPresignedUrl = async (key) => {
  if (s3 && key) {
    try {
      return await getSignedUrl(
        s3,
        new GetObjectCommand({ Bucket: config.s3.bucket, Key: key }),
        { expiresIn: config.s3.presignExpiry }
      );
    } catch {
      return null;
    }
  }
  // Local fallback — return a relative path the frontend can use if needed
  return key ? `/uploads/${key}` : null;
};

/** Best effort: a failure is logged and the old key keeps working. Returns true when the file now lives at newKey. */
export const moveObject = async (oldKey, newKey) => {
  try {
    if (s3) {
      await s3.send(new CopyObjectCommand({
        Bucket: config.s3.bucket, Key: newKey, ServerSideEncryption: 'AES256',
        CopySource: `${config.s3.bucket}/${oldKey.split('/').map(encodeURIComponent).join('/')}`,
      }));
      await s3.send(new DeleteObjectCommand({ Bucket: config.s3.bucket, Key: oldKey }));
    } else {
      const dest = path.join(LOCAL_UPLOADS, newKey);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.renameSync(path.join(LOCAL_UPLOADS, oldKey), dest);
    }
    return true;
  } catch (err) {
    logger.warn({ err: err.message, oldKey, newKey }, 'Could not move customer file');
    return false;
  }
};

/** Returns false when storage refused. logRef replaces the file key in the log where the key must not appear. */
export const deleteObject = async (key, logRef = key) => {
  try {
    if (s3) await s3.send(new DeleteObjectCommand({ Bucket: config.s3.bucket, Key: key }));
    else fs.rmSync(path.join(LOCAL_UPLOADS, key), { force: true });
    return true;
  } catch (err) {
    logger.warn({ err: err.message, key: logRef }, 'Could not delete customer file');
    return false;
  }
};
