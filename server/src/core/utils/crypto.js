// Symmetric encryption for secrets the server must read back later (e.g. OAuth refresh tokens).
// AES-256-GCM: a random IV per value, and the auth tag makes any tampering fail on decrypt.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_BYTES = 12;

function keyFrom(hexKey) {
  const key = Buffer.from(hexKey ?? '', 'hex');
  if (key.length !== 32) throw new Error('The encryption key must be 32 bytes (64 hex characters)');
  return key;
}

// "iv.tag.ciphertext", each part base64url
export function encrypt(plainText, hexKey) {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, keyFrom(hexKey), iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64url')).join('.');
}

export function decrypt(payload, hexKey) {
  const [iv, tag, encrypted] = String(payload).split('.').map((part) => Buffer.from(part, 'base64url'));
  const decipher = createDecipheriv(ALGORITHM, keyFrom(hexKey), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}
