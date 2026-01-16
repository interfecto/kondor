import { getBIP44AddressKeyDeriver } from '@metamask/key-tree';
import { publicKeyToAddress } from './address';
import { KOINOS_COIN_TYPE } from './constants';

/**
 * Koinos account derived from MetaMask's seed phrase
 */
export interface KoinosAccount {
  /** Koinos address (Base58Check encoded) */
  address: string;
  /** Compressed public key (33 bytes, hex encoded) */
  publicKey: string;
  /** Account index in BIP-44 derivation path */
  index: number;
  /** Full BIP-44 derivation path */
  path: string;
}

/**
 * Get BIP-44 entropy for Koinos from MetaMask.
 * This is the master key for coin type 659.
 *
 * Path: m/44'/659'
 */
async function getKoinosNode() {
  return await snap.request({
    method: 'snap_getBip44Entropy',
    params: {
      coinType: KOINOS_COIN_TYPE,
    },
  });
}

/**
 * Convert Uint8Array to hex string
 */
function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Derive a Koinos account at the specified index.
 *
 * Kondor's BIP-44 path: m/44'/659'/{accountIndex}'/0/0
 * - 44' = BIP-44 purpose
 * - 659' = Koinos coin type
 * - {accountIndex}' = account index (hardened, incremented for each account)
 * - 0 = external chain (for receiving)
 * - 0 = address index (always 0)
 *
 * NOTE: Kondor increments the account level (3rd), not the address level (5th).
 * This matches Kondor's HDKoinos.deriveKeyAccount() behavior.
 *
 * @param accountIndex - The account index to derive
 * @returns Derived account with address and public key
 */
export async function deriveAccount(accountIndex: number): Promise<KoinosAccount> {
  const koinosNode = await getKoinosNode();
  const deriveAddress = await getBIP44AddressKeyDeriver(koinosNode, {
    account: accountIndex,
    change: 0,
  });

  // Derive key at address index 0 (Kondor always uses 0 for address index)
  const addressKey = await deriveAddress(0);

  // Generate Koinos address from compressed public key
  const address = publicKeyToAddress(addressKey.compressedPublicKeyBytes);

  return {
    address,
    publicKey: bytesToHex(addressKey.compressedPublicKeyBytes),
    index: accountIndex,
    path: `m/44'/${KOINOS_COIN_TYPE}'/${accountIndex}'/0/0`,
  };
}

/**
 * Get the private key for signing operations.
 * This should only be used internally for signing, never exposed.
 *
 * Uses the same derivation path as deriveAccount:
 * m/44'/659'/{accountIndex}'/0/0
 *
 * @param accountIndex - The account index
 * @returns Private key bytes (32 bytes)
 */
export async function getPrivateKey(accountIndex: number): Promise<Uint8Array> {
  const koinosNode = await getKoinosNode();
  const deriveAddress = await getBIP44AddressKeyDeriver(koinosNode, {
    account: accountIndex,
    change: 0,
  });
  const addressKey = await deriveAddress(0);

  if (!addressKey.privateKeyBytes) {
    throw new Error('Failed to derive private key');
  }

  return addressKey.privateKeyBytes;
}
