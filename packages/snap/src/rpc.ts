import { NETWORKS, NetworkTag } from './constants';

// KOIN contract address (mainnet)
const KOIN_CONTRACT = '19GYjDBVXU7keLbYvMLazsGQn3GTWHjHkK';

/**
 * Make a generic RPC call to the Koinos network.
 */
export async function rpcCall(
  method: string,
  params: unknown,
  network: NetworkTag
): Promise<unknown> {
  const urls = NETWORKS[network].rpcNodes;

  for (const url of urls) {
    // Skip HTTP URLs for security
    if (url.startsWith('http://')) continue;

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method,
          params,
          id: Date.now(),
        }),
      });

      if (!response.ok) continue;

      const data = await response.json();
      if (data.error) continue;

      return data.result;
    } catch {
      continue;
    }
  }

  return null;
}

/**
 * Get KOIN balance for an address (simplified - returns "check explorer" for now)
 * Full implementation would require protobuf encoding
 */
export async function getKoinBalance(
  _address: string,
  _network: NetworkTag
): Promise<string | null> {
  // Protobuf encoding required for contract calls
  // For now, return null to indicate we can't fetch
  return null;
}

/**
 * Get mana (resource credits) for an address
 */
export async function getMana(
  address: string,
  network: NetworkTag
): Promise<string> {
  try {
    const result = await rpcCall(
      'chain.get_account_rc',
      { account: address },
      network
    ) as { rc?: string } | null;

    if (result?.rc) {
      const rc = BigInt(result.rc);
      const mana = Number(rc) / 100000000;
      return mana.toFixed(4);
    }
  } catch {
    // Ignore errors
  }
  return '0.0000';
}

/**
 * Submit a transaction to the Koinos network.
 *
 * Tries each RPC node in order until one succeeds.
 *
 * @param transaction - The signed transaction object
 * @param network - Network to submit to ('mainnet' or 'harbinger')
 * @param broadcast - Whether to broadcast (true) or just validate (false)
 * @returns The transaction receipt from the node
 */
export async function submitTransaction(
  transaction: unknown,
  network: NetworkTag,
  broadcast = true
): Promise<unknown> {
  const urls = NETWORKS[network].rpcNodes;
  const errors: string[] = [];

  for (const url of urls) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: 'chain.submit_transaction',
          params: {
            transaction,
            broadcast,
          },
          id: Date.now(),
        }),
      });

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const data = await response.json();

      if (data.error) {
        throw new Error(data.error.message || JSON.stringify(data.error));
      }

      return data.result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`${url}: ${message}`);
      // Try next node
      continue;
    }
  }

  throw new Error(`All RPC nodes failed:\n${errors.join('\n')}`);
}
