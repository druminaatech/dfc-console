import {
  PutObjectCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { randomUUID } from 'crypto';
import path from 'path';
import s3 from '../config/s3.js';
import config from '../config/env.js';
import { logger } from '../utils/logger.js';

const BUCKET = config.s3.bucket;

/**
 * Upload a file buffer to S3.
 * @param {Buffer} buffer
 * @param {string} originalName  - original filename (used for extension)
 * @param {string} mimeType
 * @param {string} folder        - e.g. 'documents', 'photos', 'receipts'
 * @returns {Promise<{ key: string, url: string }>}
 */
export async function uploadFile(buffer, originalName, mimeType, folder = 'uploads') {
  const ext = path.extname(originalName).toLowerCase();
  // Readable key (folder/date/name-shortid.ext) so the file is easy to find in the S3 console
  const base = path.basename(originalName, ext).replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 40) || 'file';
  const key = `${folder}/${new Date().toISOString().slice(0, 10)}/${base}-${randomUUID().slice(0, 8)}${ext}`;

  await s3.send(
    new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      Body: buffer,
      ContentType: mimeType,
      ServerSideEncryption: 'AES256',
      ContentDisposition: `attachment; filename="${path.basename(originalName)}"`,
    })
  );

  logger.info({ key, folder }, 'File uploaded to S3');
  return { key, url: buildPublicUrl(key) };
}

/** Read a whole object into memory. For small files only (profile photos). */
export async function getFileBuffer(key) {
  const res = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
  return Buffer.from(await res.Body.transformToByteArray());
}

/**
 * Generate a pre-signed GET URL (temporary download link).
 * @param {string} key
 * @param {number} [expiresIn]  - seconds, defaults to config value
 * @returns {Promise<string>}
 */
export async function getPresignedUrl(key, expiresIn = config.s3.presignExpiry) {
  const command = new GetObjectCommand({ Bucket: BUCKET, Key: key });
  return getSignedUrl(s3, command, { expiresIn });
}

/**
 * Delete a file from S3.
 * @param {string} key
 */
export async function deleteFile(key) {
  await s3.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
  logger.info({ key }, 'File deleted from S3');
}

/**
 * Check if a file exists in S3.
 * @param {string} key
 * @returns {Promise<boolean>}
 */
export async function fileExists(key) {
  try {
    await s3.send(new HeadObjectCommand({ Bucket: BUCKET, Key: key }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Build a public URL for a key (only works if bucket is public).
 * For private buckets use getPresignedUrl() instead.
 */
function buildPublicUrl(key) {
  if (config.s3.endpoint && !config.s3.endpoint.includes('amazonaws.com')) {
    // MinIO or custom S3-compatible
    return `${config.s3.endpoint}/${BUCKET}/${key}`;
  }
  return `https://${BUCKET}.s3.${config.s3.region}.amazonaws.com/${key}`;
}

export default { uploadFile, getPresignedUrl, deleteFile, fileExists };
