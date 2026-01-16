/**
 * Test script to verify Koinos address generation matches Kondor wallet.
 *
 * Uses the same BIP-44 derivation path: m/44'/659'/0'/0/{index}
 *
 * Run: node test-address.mjs
 */

import { Mnemonic, HDNodeWallet } from 'ethers';
import { sha256 } from '@noble/hashes/sha256';
import { ripemd160 } from '@noble/hashes/ripemd160';
import bs58 from 'bs58';

// Kondor's test mnemonic (from src/shared/store.js)
const TEST_MNEMONIC = 'world fan solution purse offer wide cigar yard want ordinary extend rubber';

// Expected addresses from Kondor test data
// NOTE: Kondor increments the ACCOUNT index (3rd level), not ADDRESS index (5th level)
// Path format: m/44'/659'/{account}'/0/0
const KONDOR_EXPECTED = {
  // Path: m/44'/659'/0'/0/0
  0: '17Gp6JfuPjFMAzdNMGNbyFDCYS6zN428aW',
  // Path: m/44'/659'/1'/0/0
  1: '1M1mXKrtB5QDscNmb1tVGfJeAW2G2aawgB',
  // Path: m/44'/659'/2'/0/0
  2: '13uM85E2sNUhjuyk98F3EftxNZT7uetynP',
};

/**
 * Generate Koinos address from compressed public key (same as our address.ts)
 */
function publicKeyToAddress(compressedPubKey) {
  // SHA256 -> RIPEMD160
  const hash = ripemd160(sha256(compressedPubKey));

  // Version byte (0x00) + hash
  const versioned = new Uint8Array(21);
  versioned[0] = 0x00;
  versioned.set(hash, 1);

  // Checksum (first 4 bytes of double SHA256)
  const checksum = sha256(sha256(versioned)).slice(0, 4);

  // Combine and encode
  const address = new Uint8Array(25);
  address.set(versioned);
  address.set(checksum, 21);

  return bs58.encode(address);
}

/**
 * Derive Koinos account using ethers.js (same approach as Kondor's HDKoinos.ts)
 *
 * Kondor's path: m/44'/659'/{accountIndex}'/0/0
 * - 44' = BIP-44
 * - 659' = Koinos coin type
 * - {accountIndex}' = account index (hardened)
 * - 0 = external chain
 * - 0 = first address
 */
function deriveKoinosAccount(mnemonic, accountIndex) {
  // Create HD wallet from mnemonic with full derivation path
  // Kondor increments the account level (3rd), not the address level (5th)
  const path = `m/44'/659'/${accountIndex}'/0/0`;
  const derived = HDNodeWallet.fromPhrase(mnemonic, undefined, path);

  // Get compressed public key (ethers returns uncompressed, we need to compress it)
  // The publicKey from ethers starts with 0x04 (uncompressed) - we need compressed format
  const pubKeyHex = derived.publicKey.slice(2); // Remove 0x prefix
  const pubKeyBytes = Buffer.from(pubKeyHex, 'hex');

  // Compress the public key (65 bytes uncompressed -> 33 bytes compressed)
  let compressedPubKey;
  if (pubKeyBytes.length === 65 && pubKeyBytes[0] === 0x04) {
    // Uncompressed format: 04 + x(32) + y(32)
    const x = pubKeyBytes.slice(1, 33);
    const y = pubKeyBytes.slice(33, 65);
    const prefix = (y[31] & 1) === 0 ? 0x02 : 0x03;
    compressedPubKey = Buffer.concat([Buffer.from([prefix]), x]);
  } else if (pubKeyBytes.length === 33) {
    // Already compressed
    compressedPubKey = pubKeyBytes;
  } else {
    throw new Error(`Unexpected public key format: ${pubKeyBytes.length} bytes`);
  }

  // Generate address
  const address = publicKeyToAddress(compressedPubKey);

  return {
    path,
    address,
    publicKey: '0x' + compressedPubKey.toString('hex'),
    privateKey: derived.privateKey,
  };
}

// Run the test
console.log('Koinos Address Generation Test');
console.log('================================');
console.log(`Mnemonic: ${TEST_MNEMONIC}`);
console.log('');

let allMatch = true;
for (let i = 0; i < 3; i++) {
  const account = deriveKoinosAccount(TEST_MNEMONIC, i);
  const expected = KONDOR_EXPECTED[i];
  const matches = account.address === expected;
  if (!matches) allMatch = false;

  console.log(`Account ${i}:`);
  console.log(`  Path:     ${account.path}`);
  console.log(`  Generated: ${account.address}`);
  console.log(`  Expected:  ${expected}`);
  console.log(`  Match:     ${matches ? '✅ YES' : '❌ NO'}`);
  console.log('');
}

console.log('================================');
if (allMatch) {
  console.log('✅ All addresses match Kondor! Address generation is compatible.');
} else {
  console.log('❌ Some addresses do not match. Check derivation logic.');
}
console.log('');
