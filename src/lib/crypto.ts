import crypto from 'node:crypto';
import type { ScriptConfig } from '@/lib/types';

const ENCRYPTED_PREFIX = 'enc:v1:';
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;

function getRawEncryptionKey(): string {
  return process.env.SCRIPTFORM_ENCRYPTION_KEY?.trim() ?? '';
}

export function isEncryptionConfigured(): boolean {
  return getRawEncryptionKey().length > 0;
}

function deriveAesKey(): Buffer {
  const raw = getRawEncryptionKey();
  if (!raw) {
    throw new Error(
      'SCRIPTFORM_ENCRYPTION_KEY is not configured; cannot decrypt encrypted secrets'
    );
  }
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

export function encryptString(plaintext: string): string {
  if (!isEncryptionConfigured()) {
    return plaintext;
  }
  if (plaintext.startsWith(ENCRYPTED_PREFIX)) {
    return plaintext;
  }

  const key = deriveAesKey();
  const iv = crypto.randomBytes(IV_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return `${ENCRYPTED_PREFIX}${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptString(value: string): string {
  if (!value.startsWith(ENCRYPTED_PREFIX)) {
    return value;
  }

  const rest = value.slice(ENCRYPTED_PREFIX.length);
  const parts = rest.split(':');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted secret payload');
  }

  const [ivHex, tagHex, cipherHex] = parts;
  const iv = Buffer.from(ivHex, 'hex');
  const tag = Buffer.from(tagHex, 'hex');
  const ciphertext = Buffer.from(cipherHex, 'hex');

  if (iv.length !== IV_BYTES || tag.length !== AUTH_TAG_BYTES) {
    throw new Error('Invalid encrypted secret metadata');
  }

  const key = deriveAesKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function encryptScriptConfigSecrets(config: ScriptConfig): ScriptConfig {
  const encryptedSecrets: Record<string, string> = {};
  for (const [k, v] of Object.entries(config.secrets ?? {})) {
    if (typeof v === 'string') {
      encryptedSecrets[k] = encryptString(v);
    }
  }
  return {
    allowedDomains: [...(config.allowedDomains ?? [])],
    secrets: encryptedSecrets,
  };
}

export function decryptScriptConfigSecrets(config: ScriptConfig): ScriptConfig {
  const decryptedSecrets: Record<string, string> = {};
  for (const [k, v] of Object.entries(config.secrets ?? {})) {
    if (typeof v === 'string') {
      decryptedSecrets[k] = decryptString(v);
    }
  }
  return {
    allowedDomains: [...(config.allowedDomains ?? [])],
    secrets: decryptedSecrets,
  };
}
