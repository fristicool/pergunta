import crypto from 'node:crypto';
import type { ScriptConfig } from '@/lib/types';

const ENCRYPTED_PREFIX = 'enc:v1:';
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;

function getRawEncryptionKey(): string {
  return process.env.PERGUNTA_ENCRYPTION_KEY?.trim() ?? '';
}

export function isEncryptionConfigured(): boolean {
  const raw = getRawEncryptionKey();
  return raw.length > 0 && !raw.startsWith('replace-with-');
}

function deriveAesKey(): Buffer {
  const raw = getRawEncryptionKey();
  if (!raw || raw.startsWith('replace-with-')) {
    throw new Error(
      'PERGUNTA_ENCRYPTION_KEY is not configured; cannot encrypt or decrypt secrets'
    );
  }
  return crypto.createHash('sha256').update(raw, 'utf8').digest();
}

function isBuildPhase(): boolean {
  return process.env.NEXT_PHASE === 'phase-production-build';
}

function warnMissingEncryptionKeyOnce(): void {
  const g = globalThis as typeof globalThis & { __perguntaWarnedNoEncKey?: boolean };
  if (g.__perguntaWarnedNoEncKey || isBuildPhase()) return;
  if (process.env.NODE_ENV === 'production') {
    g.__perguntaWarnedNoEncKey = true;
    console.warn(
      '[pergunta/crypto] WARNING: PERGUNTA_ENCRYPTION_KEY is not set; secrets will be stored in plaintext.'
    );
  }
}

export function encryptString(plaintext: string): string {
  if (!isEncryptionConfigured()) {
    if (process.env.NODE_ENV === 'production' && !isBuildPhase()) {
      throw new Error(
        'PERGUNTA_ENCRYPTION_KEY must be configured in production to encrypt secrets.'
      );
    }
    warnMissingEncryptionKeyOnce();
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

export function encryptSecretMap(
  secrets: Record<string, string>
): Record<string, string> {
  const encryptedSecrets: Record<string, string> = {};
  for (const [k, v] of Object.entries(secrets ?? {})) {
    if (typeof v === 'string') {
      encryptedSecrets[k] = encryptString(v);
    }
  }
  return encryptedSecrets;
}

export function decryptSecretMap(
  secrets: Record<string, string>
): Record<string, string> {
  const decryptedSecrets: Record<string, string> = {};
  for (const [k, v] of Object.entries(secrets ?? {})) {
    if (typeof v === 'string') {
      try {
        decryptedSecrets[k] = decryptString(v);
      } catch (err) {
        console.error(
          `[pergunta/crypto] Failed to decrypt secret key "${k}":`,
          err instanceof Error ? err.message : String(err)
        );
      }
    }
  }
  return decryptedSecrets;
}

export function encryptScriptConfigSecrets(config: ScriptConfig): ScriptConfig {
  return {
    allowedDomains: [...(config.allowedDomains ?? [])],
    secrets: encryptSecretMap(config.secrets ?? {}),
  };
}

export function decryptScriptConfigSecrets(config: ScriptConfig): ScriptConfig {
  return {
    allowedDomains: [...(config.allowedDomains ?? [])],
    secrets: decryptSecretMap(config.secrets ?? {}),
  };
}
