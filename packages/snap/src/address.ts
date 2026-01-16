import { sha256 } from '@noble/hashes/sha256';
import { ripemd160 } from '@noble/hashes/ripemd160';
import bs58 from 'bs58';

/**
 * Generate a Koinos address from a compressed public key.
 *
 * Koinos uses the same address format as Bitcoin P2PKH:
 * 1. SHA256 hash of compressed public key
 * 2. RIPEMD160 of SHA256 result
 * 3. Prepend version byte (0x00 for mainnet)
 * 4. Append 4-byte checksum (first 4 bytes of double SHA256)
 * 5. Base58 encode the result
 *
 * @param compressedPubKey - 33-byte compressed public key
 * @returns Koinos address (e.g., "1NRYHBYr9qxYQAeVqfdSvyjJemRQ4qD3Mt")
 */
export function publicKeyToAddress(compressedPubKey: Uint8Array): string {
  // Step 1: SHA256 hash of public key
  const sha256Hash = sha256(compressedPubKey);

  // Step 2: RIPEMD160 of SHA256 result (20 bytes)
  const publicKeyHash = ripemd160(sha256Hash);

  // Step 3: Prepend version byte (0x00 for mainnet)
  const versioned = new Uint8Array(21);
  versioned[0] = 0x00;
  versioned.set(publicKeyHash, 1);

  // Step 4: Calculate checksum (first 4 bytes of double SHA256)
  const checksum = sha256(sha256(versioned)).slice(0, 4);

  // Step 5: Append checksum and Base58 encode
  const addressBytes = new Uint8Array(25);
  addressBytes.set(versioned);
  addressBytes.set(checksum, 21);

  return bs58.encode(addressBytes);
}

/**
 * Validate a Koinos address checksum.
 *
 * @param address - Koinos address to validate
 * @returns true if valid, false otherwise
 */
export function validateAddress(address: string): boolean {
  try {
    const decoded = bs58.decode(address);

    // Must be exactly 25 bytes (1 version + 20 hash + 4 checksum)
    if (decoded.length !== 25) {
      return false;
    }

    // Extract payload and checksum
    const payload = decoded.slice(0, 21);
    const checksum = decoded.slice(21);

    // Calculate expected checksum
    const calculatedChecksum = sha256(sha256(payload)).slice(0, 4);

    // Compare checksums
    return checksum.every((byte, i) => byte === calculatedChecksum[i]);
  } catch {
    return false;
  }
}
