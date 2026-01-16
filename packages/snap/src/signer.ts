import * as secp from '@noble/secp256k1';
import { sha256 } from '@noble/hashes/sha256';
import { getPrivateKey } from './keyring';

/**
 * Encode bytes to Base64URL (URL-safe Base64 WITH padding).
 * Koinos uses base64url format but keeps the = padding.
 */
function toBase64Url(bytes: Uint8Array): string {
  // Convert to regular base64
  const base64 = btoa(String.fromCharCode(...bytes));
  // Make URL-safe: replace + with -, / with _ (keep = padding!)
  return base64.replace(/\+/g, '-').replace(/\//g, '_');
}

/**
 * Decode Base64URL string to bytes.
 */
function fromBase64Url(str: string): Uint8Array {
  // Restore standard base64: replace - with +, _ with /
  let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
  // Add padding if needed
  while (base64.length % 4) {
    base64 += '=';
  }
  const binary = atob(base64);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/**
 * Sign an arbitrary message with a Koinos account.
 *
 * The message is hashed with SHA256 before signing.
 * Returns a 65-byte signature: r (32) + s (32) + recovery (1)
 *
 * @param message - The message string to sign
 * @param accountIndex - The account index to sign with
 * @returns Base64URL encoded signature
 */
export async function signMessage(
  message: string,
  accountIndex: number
): Promise<string> {
  const privateKey = await getPrivateKey(accountIndex);

  // Hash the message with SHA256
  const msgBytes = new TextEncoder().encode(message);
  const hash = sha256(msgBytes);

  // Sign the hash
  const sig = await secp.signAsync(hash, privateKey, { lowS: true });

  // Build 65-byte signature: recovery (1) + r (32) + s (32)
  // Koinos uses Bitcoin-style format with recovery byte FIRST
  // Recovery ID: 31 + recovery for compressed keys
  const sigBytes = new Uint8Array(65);
  sigBytes[0] = 31 + sig.recovery; // recovery byte first
  sigBytes.set(sig.toCompactRawBytes(), 1); // r + s after recovery byte

  return toBase64Url(sigBytes);
}

/**
 * Sign a Koinos transaction by its ID.
 *
 * Koinos transaction IDs are multihash-encoded SHA256 hashes.
 * Format: 0x1220 (SHA256 identifier) + 32 bytes of hash = 34 bytes
 *
 * However, koilib may send different formats:
 * - 34 bytes: standard multihash (0x1220 + 32-byte hash)
 * - 32 bytes: raw hash without prefix
 * - Other: we'll look for the multihash prefix or hash the data
 *
 * @param transactionId - Base64URL encoded transaction ID
 * @param accountIndex - The account index to sign with
 * @returns Base64URL encoded signature
 */
export async function signTransaction(
  transactionId: string,
  accountIndex: number
): Promise<string> {
  const privateKey = await getPrivateKey(accountIndex);

  // Decode the transaction ID from Base64URL
  const idBytes = fromBase64Url(transactionId);

  let hash: Uint8Array;

  if (idBytes.length === 34 && idBytes[0] === 0x12 && idBytes[1] === 0x20) {
    // Standard multihash format: 0x1220 + 32-byte hash
    hash = idBytes.slice(2);
  } else if (idBytes.length === 32) {
    // Raw 32-byte hash without prefix
    hash = idBytes;
  } else {
    // koilib might send the full transaction for hashing
    // or the ID in a different format - hash it to get 32 bytes
    // First, check if there's a multihash prefix anywhere
    const prefixIndex = findMultihashPrefix(idBytes);
    if (prefixIndex >= 0 && prefixIndex + 34 <= idBytes.length) {
      // Found multihash prefix, extract the hash
      hash = idBytes.slice(prefixIndex + 2, prefixIndex + 34);
    } else {
      // No recognizable format - hash the entire data
      // This handles cases where koilib sends serialized transaction
      hash = sha256(idBytes);
    }
  }

  // Sign the hash
  const sig = await secp.signAsync(hash, privateKey, { lowS: true });

  // Build 65-byte signature: recovery (1) + r (32) + s (32)
  // Koinos uses Bitcoin-style format with recovery byte FIRST
  // Recovery ID: 31 + recovery for compressed keys
  const sigBytes = new Uint8Array(65);
  sigBytes[0] = 31 + sig.recovery; // recovery byte first
  sigBytes.set(sig.toCompactRawBytes(), 1); // r + s after recovery byte

  return toBase64Url(sigBytes);
}

/**
 * Find the multihash prefix (0x1220) in a byte array.
 */
function findMultihashPrefix(bytes: Uint8Array): number {
  for (let i = 0; i < bytes.length - 1; i++) {
    if (bytes[i] === 0x12 && bytes[i + 1] === 0x20) {
      return i;
    }
  }
  return -1;
}

/**
 * Sign a raw hash directly (for advanced use cases).
 *
 * @param hash - 32-byte hash to sign
 * @param accountIndex - The account index to sign with
 * @returns Base64URL encoded signature
 */
export async function signHash(
  hash: Uint8Array,
  accountIndex: number
): Promise<string> {
  if (hash.length !== 32) {
    throw new Error(`Invalid hash length: expected 32 bytes, got ${hash.length}`);
  }

  const privateKey = await getPrivateKey(accountIndex);
  const sig = await secp.signAsync(hash, privateKey, { lowS: true });

  // Build 65-byte signature: recovery (1) + r (32) + s (32)
  // Koinos uses Bitcoin-style format with recovery byte FIRST
  const sigBytes = new Uint8Array(65);
  sigBytes[0] = 31 + sig.recovery; // recovery byte first
  sigBytes.set(sig.toCompactRawBytes(), 1); // r + s after recovery byte

  return toBase64Url(sigBytes);
}
