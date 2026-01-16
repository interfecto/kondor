import type { OnRpcRequestHandler, OnHomePageHandler } from '@metamask/snaps-sdk';
import { panel, heading, text, copyable, divider, row, address as addressUI } from '@metamask/snaps-sdk';
import { deriveAccount } from './keyring';
import { signMessage, signTransaction } from './signer';
import { submitTransaction, getKoinBalance, getMana } from './rpc';
import { NETWORKS, NetworkTag } from './constants';

/**
 * Snap persistent state
 */
interface SnapState {
  accounts: Array<{
    address: string;
    index: number;
    name: string;
  }>;
  network: NetworkTag;
}

/**
 * Get current state from Snap storage
 */
async function getState(): Promise<SnapState> {
  const state = await snap.request({
    method: 'snap_manageState',
    params: { operation: 'get' },
  });
  return (state as SnapState) || { accounts: [], network: 'mainnet' };
}

/**
 * Save state to Snap storage
 */
async function setState(state: SnapState): Promise<void> {
  await snap.request({
    method: 'snap_manageState',
    params: { operation: 'update', newState: state },
  });
}

/**
 * Transaction structure from dApps (built with koilib)
 */
interface KoinosTransaction {
  id: string;
  header: {
    chain_id?: string;
    rc_limit?: string;
    nonce?: string;
    operation_merkle_root?: string;
    payer?: string;
    payee?: string;
  };
  operations: unknown[];
  signatures?: string[];
}

/**
 * Main RPC request handler for the Snap.
 *
 * Supported methods:
 * - koinos_getAccounts: Get list of accounts
 * - koinos_createAccount: Create a new account
 * - koinos_getNetwork: Get current network info
 * - koinos_setNetwork: Switch network
 * - koinos_signMessage: Sign an arbitrary message
 * - koinos_signTransaction: Sign a transaction (without broadcasting)
 * - koinos_sendTransaction: Sign and broadcast a transaction
 */
export const onRpcRequest: OnRpcRequestHandler = async ({ origin, request }) => {
  const state = await getState();

  switch (request.method) {
    // ===== Account Management =====

    case 'koinos_getAccounts': {
      // Return full account info including public keys
      const accountsWithKeys = await Promise.all(
        state.accounts.map(async (acc) => {
          const derived = await deriveAccount(acc.index);
          return {
            address: acc.address,
            name: acc.name,
            publicKey: derived.publicKey,
            index: acc.index,
          };
        })
      );
      return { accounts: accountsWithKeys };
    }

    case 'koinos_createAccount': {
      const params = request.params as { name?: string } | undefined;
      const name = params?.name;
      const index = state.accounts.length;

      const account = await deriveAccount(index);

      state.accounts.push({
        address: account.address,
        index,
        name: name || `Account ${index + 1}`,
      });

      await setState(state);

      return {
        address: account.address,
        name: state.accounts[index].name,
        publicKey: account.publicKey,
      };
    }

    // ===== Network =====

    case 'koinos_getNetwork': {
      return {
        network: state.network,
        ...NETWORKS[state.network],
      };
    }

    case 'koinos_setNetwork': {
      const params = request.params as { network: NetworkTag };
      const { network } = params;

      if (!NETWORKS[network]) {
        throw new Error(
          `Invalid network: ${network}. Must be "mainnet" or "harbinger"`
        );
      }

      state.network = network;
      await setState(state);

      return { success: true, network };
    }

    // ===== Signing =====

    case 'koinos_signMessage': {
      const params = request.params as { message: string; address: string };
      const { message, address } = params;

      const account = state.accounts.find((a) => a.address === address);
      if (!account) {
        throw new Error(`Account not found: ${address}`);
      }

      // Show confirmation dialog
      const approved = await snap.request({
        method: 'snap_dialog',
        params: {
          type: 'confirmation',
          content: panel([
            heading('Sign Message'),
            text(`**Origin:** ${origin}`),
            divider(),
            text(`**Account:** ${account.name}`),
            copyable(address),
            divider(),
            text('**Message:**'),
            copyable(
              message.length > 300 ? `${message.slice(0, 300)}...` : message
            ),
          ]),
        },
      });

      if (!approved) {
        throw new Error('User rejected signature request');
      }

      const signature = await signMessage(message, account.index);
      return { signature };
    }

    case 'koinos_signTransaction': {
      const params = request.params as {
        transaction: KoinosTransaction;
        address: string;
      };
      const { transaction, address } = params;

      const account = state.accounts.find((a) => a.address === address);
      if (!account) {
        throw new Error(`Account not found: ${address}`);
      }

      if (!transaction.id) {
        throw new Error('Transaction must have an ID');
      }

      // Show confirmation dialog
      const approved = await snap.request({
        method: 'snap_dialog',
        params: {
          type: 'confirmation',
          content: panel([
            heading('Sign Transaction'),
            text(`**Origin:** ${origin}`),
            divider(),
            text(`**Account:** ${account.name}`),
            copyable(address),
            divider(),
            text(`**Network:** ${NETWORKS[state.network].name}`),
            text(`**Operations:** ${transaction.operations.length}`),
            text(`**Transaction ID:**`),
            copyable(transaction.id),
          ]),
        },
      });

      if (!approved) {
        throw new Error('User rejected transaction');
      }

      const signature = await signTransaction(transaction.id, account.index);

      return {
        ...transaction,
        signatures: [...(transaction.signatures || []), signature],
      };
    }

    case 'koinos_sendTransaction': {
      const params = request.params as {
        transaction: KoinosTransaction;
        address: string;
      };
      const { transaction, address } = params;

      const account = state.accounts.find((a) => a.address === address);
      if (!account) {
        throw new Error(`Account not found: ${address}`);
      }

      if (!transaction.id) {
        throw new Error('Transaction must have an ID');
      }

      // Sign if not already signed
      let signedTx = transaction;
      if (!transaction.signatures?.length) {
        // Show confirmation dialog for signing
        const approved = await snap.request({
          method: 'snap_dialog',
          params: {
            type: 'confirmation',
            content: panel([
              heading('Sign & Send Transaction'),
              text(`**Origin:** ${origin}`),
              divider(),
              text(`**Account:** ${account.name}`),
              copyable(address),
              divider(),
              text(`**Network:** ${NETWORKS[state.network].name}`),
              text(`**Operations:** ${transaction.operations.length}`),
            ]),
          },
        });

        if (!approved) {
          throw new Error('User rejected transaction');
        }

        const signature = await signTransaction(transaction.id, account.index);
        signedTx = {
          ...transaction,
          signatures: [signature],
        };
      }

      // Broadcast to network
      const result = await submitTransaction(signedTx, state.network, true);

      // Notify user
      await snap.request({
        method: 'snap_notify',
        params: {
          type: 'inApp',
          message: `Transaction sent to ${NETWORKS[state.network].name}!`,
        },
      });

      return result;
    }

    default:
      throw new Error(`Unknown method: ${request.method}`);
  }
};

/**
 * Home page handler - displays account info in MetaMask
 */
export const onHomePage: OnHomePageHandler = async () => {
  const state = await getState();
  const network = state.network || 'mainnet';

  // If no accounts, show welcome message
  if (state.accounts.length === 0) {
    return {
      content: panel([
        heading('Koinos Wallet'),
        text('No accounts yet. Connect to a dApp to create your first account.'),
        divider(),
        text(`**Network:** ${NETWORKS[network].name}`),
      ]),
    };
  }

  // Build account panels
  const accountPanels = [];

  for (const account of state.accounts) {
    const mana = await getMana(account.address, network);

    accountPanels.push(
      divider(),
      text(`**${account.name}**`),
      copyable(account.address),
      row('KOIN', text(mana)),
      text(`[View on Explorer](${NETWORKS[network].explorer.replace('/tx/', '/address/')}${account.address})`),
    );
  }

  return {
    content: panel([
      heading('🔷 Koinos Wallet'),
      row('Network', text(NETWORKS[network].name)),
      row('Accounts', text(`${state.accounts.length}`)),
      ...accountPanels,
    ]),
  };
};
