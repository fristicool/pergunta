import crypto from 'node:crypto';
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Block } from '@/lib/types';

const MAX_UPLOAD_SIZE_MB = 25;
const DEFAULT_UPLOAD_SIZE_MB = 5;
const PRESIGN_PUT_TTL_SECONDS = 300; // 5 minutes
const PRESIGN_GET_TTL_SECONDS = 300; // 5 minutes

const globalForR2 = globalThis as typeof globalThis & {
  __perguntaR2Client?: S3Client;
  __perguntaR2Fingerprint?: string;
};

export function resolveR2Endpoint(
  accountId: string,
  explicitEndpoint?: string
): string {
  const custom = explicitEndpoint?.trim() ?? '';
  if (custom) {
    const withScheme = /^https?:\/\//i.test(custom)
      ? custom
      : `https://${custom}`;
    return withScheme.replace(/\/+$/, '');
  }

  const trimmed = accountId.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    const parsed = new URL(trimmed);
    return parsed.origin;
  }

  if (trimmed.toLowerCase().includes('.r2.cloudflarestorage.com')) {
    const host = trimmed.replace(/\/.*$/, '');
    return `https://${host}`;
  }

  const normalizedId = trimmed.replace(/\/+$/, '');
  return `https://${normalizedId}.r2.cloudflarestorage.com`;
}

function getR2Env() {
  return {
    accountId: process.env.R2_ACCOUNT_ID?.trim() ?? '',
    endpoint: process.env.R2_ENDPOINT?.trim() ?? '',
    accessKeyId: process.env.R2_ACCESS_KEY_ID?.trim() ?? '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY?.trim() ?? '',
    bucketName: process.env.R2_BUCKET_NAME?.trim() ?? '',
    publicBaseUrl:
      process.env.R2_PUBLIC_BASE_URL?.trim().replace(/\/+$/, '') ?? '',
  };
}

export function isR2Configured(): boolean {
  const env = getR2Env();
  return (
    (env.accountId.length > 0 || env.endpoint.length > 0) &&
    env.accessKeyId.length > 0 &&
    env.secretAccessKey.length > 0 &&
    env.bucketName.length > 0
  );
}

function getR2Client(): S3Client {
  if (!isR2Configured()) {
    throw new Error('Cloudflare R2 storage is not configured');
  }

  const env = getR2Env();
  const endpoint = resolveR2Endpoint(env.accountId, env.endpoint);
  const fingerprint = `${endpoint}|${env.accessKeyId}|${env.secretAccessKey}`;

  if (
    !globalForR2.__perguntaR2Client ||
    globalForR2.__perguntaR2Fingerprint !== fingerprint
  ) {
    globalForR2.__perguntaR2Client = new S3Client({
      region: 'auto',
      endpoint,
      credentials: {
        accessKeyId: env.accessKeyId,
        secretAccessKey: env.secretAccessKey,
      },
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
    globalForR2.__perguntaR2Fingerprint = fingerprint;
  }

  return globalForR2.__perguntaR2Client;
}

export function sanitizeFilename(rawName: string): string {
  const base = rawName.split(/[\\/]/).pop() ?? 'file';
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/\.{2,}/g, '.');

  if (!cleaned || cleaned === '.') {
    return 'upload';
  }
  return cleaned.slice(0, 100);
}

export function buildSubmissionObjectKey(
  formId: string,
  _blockKey: string,
  filename: string
): string {
  const safeFormId = formId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeFile = sanitizeFilename(filename);
  return `forms/${safeFormId}/submissions/${crypto.randomUUID()}-${safeFile}`;
}

export function buildAssetObjectKey(
  formId: string,
  kind: 'cover' | 'image',
  filename: string
): string {
  const safeFormId = formId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeFile = sanitizeFilename(filename);
  return `forms/${safeFormId}/assets/${kind}-${crypto.randomUUID()}-${safeFile}`;
}

export function findBlockByKey(blocks: Block[], key: string): Block | null {
  for (const block of blocks) {
    if (block.key === key) {
      return block;
    }
    if (Array.isArray(block.children) && block.children.length > 0) {
      const found = findBlockByKey(block.children, key);
      if (found) return found;
    }
  }
  return null;
}

function matchesAcceptRule(
  filename: string,
  contentType: string,
  accept?: string
): boolean {
  if (!accept || !accept.trim()) return true;
  const tokens = accept
    .split(',')
    .map((t) => t.trim().toLowerCase())
    .filter(Boolean);
  if (tokens.length === 0) return true;

  const lowerName = filename.toLowerCase();
  const lowerType = (contentType || '').toLowerCase();

  return tokens.some((token) => {
    if (token === '*/*') return true;
    if (token.startsWith('.')) return lowerName.endsWith(token);
    if (token.endsWith('/*')) {
      const prefix = token.slice(0, -1);
      return lowerType.startsWith(prefix);
    }
    return lowerType === token;
  });
}

export function validateUploadConstraints(
  block: Block,
  file: { filename: string; contentType: string; size: number }
): { ok: true } | { ok: false; error: string; status: number } {
  if (block.type !== 'file' && block.type !== 'signature') {
    return {
      ok: false,
      error: `Block "${block.key}" does not accept file uploads`,
      status: 400,
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      ok: false,
      error: 'File size must be greater than 0 bytes',
      status: 400,
    };
  }

  const configuredMaxMb =
    typeof block.maxFileSizeMb === 'number' && block.maxFileSizeMb > 0
      ? Math.min(block.maxFileSizeMb, MAX_UPLOAD_SIZE_MB)
      : DEFAULT_UPLOAD_SIZE_MB;
  const maxBytes = configuredMaxMb * 1024 * 1024;

  if (file.size > maxBytes) {
    return {
      ok: false,
      error: `File exceeds maximum size of ${configuredMaxMb} MB`,
      status: 413,
    };
  }

  const acceptRule =
    block.type === 'signature' ? 'image/png,image/*' : block.accept;
  if (!matchesAcceptRule(file.filename, file.contentType, acceptRule)) {
    return {
      ok: false,
      error: `Unsupported file type. Allowed: ${acceptRule || 'any'}`,
      status: 400,
    };
  }

  return { ok: true };
}

export function resolvePublicAssetUrl(key: string): string {
  const { publicBaseUrl } = getR2Env();
  if (publicBaseUrl) {
    return `${publicBaseUrl}/${key}`;
  }
  return `/api/uploads/asset?key=${encodeURIComponent(key)}`;
}

export async function uploadObjectBuffer(input: {
  key: string;
  body: Buffer | Uint8Array;
  contentType: string;
}): Promise<{ key: string }> {
  const client = getR2Client();
  const { bucketName } = getR2Env();

  await client.send(
    new PutObjectCommand({
      Bucket: bucketName,
      Key: input.key,
      Body: input.body,
      ContentType: input.contentType || 'application/octet-stream',
      ContentLength: input.body.byteLength,
    })
  );

  return { key: input.key };
}

export async function createPresignedUploadUrl(input: {
  key: string;
  contentType: string;
  contentLength: number;
  expiresIn?: number;
}): Promise<{ uploadUrl: string; key: string }> {
  const client = getR2Client();
  const { bucketName } = getR2Env();

  const command = new PutObjectCommand({
    Bucket: bucketName,
    Key: input.key,
    ContentType: input.contentType || 'application/octet-stream',
    ContentLength: input.contentLength,
  });

  const uploadUrl = await getSignedUrl(client, command, {
    expiresIn: input.expiresIn ?? PRESIGN_PUT_TTL_SECONDS,
  });

  return { uploadUrl, key: input.key };
}

export async function createPresignedDownloadUrl(input: {
  key: string;
  filename?: string;
  expiresIn?: number;
}): Promise<string> {
  const client = getR2Client();
  const { bucketName } = getR2Env();

  const safeFilename = input.filename
    ? sanitizeFilename(input.filename)
    : undefined;

  const command = new GetObjectCommand({
    Bucket: bucketName,
    Key: input.key,
    ...(safeFilename
      ? {
          ResponseContentDisposition: `attachment; filename="${safeFilename}"`,
        }
      : {}),
  });

  return await getSignedUrl(client, command, {
    expiresIn: input.expiresIn ?? PRESIGN_GET_TTL_SECONDS,
  });
}
