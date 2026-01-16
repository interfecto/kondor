/**
 * Kondor Compatibility Layer for Koinos MetaMask Snap
 *
 * This script injects a `window.kondor` object that mimics the Kondor wallet API,
 * allowing existing Koinos dApps to work with the MetaMask Snap without modifications.
 *
 * Usage: Include this script before any dApp code that expects window.kondor
 */

(function() {
  'use strict';

  const SNAP_ID = 'local:http://localhost:8080';

  // Check if MetaMask is available
  function getMetaMask() {
    if (typeof window.ethereum === 'undefined') {
      throw new Error('MetaMask not found. Please install MetaMask Flask.');
    }
    return window.ethereum;
  }

  // Connect to the Koinos Snap
  async function connectSnap() {
    const ethereum = getMetaMask();

    try {
      await ethereum.request({
        method: 'wallet_requestSnaps',
        params: {
          [SNAP_ID]: {},
        },
      });
      return true;
    } catch (error) {
      console.error('Failed to connect to Koinos Snap:', error);
      throw error;
    }
  }

  // Call a method on the Snap
  async function callSnap(method, params = {}) {
    const ethereum = getMetaMask();

    return await ethereum.request({
      method: 'wallet_invokeSnap',
      params: {
        snapId: SNAP_ID,
        request: {
          method,
          params,
        },
      },
    });
  }

  /**
   * Signer class that wraps Snap signing functionality
   * Compatible with koilib's Signer interface
   */
  class SnapSigner {
    constructor(address, publicKey, accountIndex) {
      this.address = address;
      this.publicKey = publicKey;
      this.accountIndex = accountIndex;
      this.provider = null;
    }

    getAddress() {
      return this.address;
    }

    getPublicKey() {
      return this.publicKey;
    }

    // koilib may check for these - return null to indicate we can't expose them
    getPrivateKey() {
      return null; // Private key stays in Snap
    }

    /**
     * Sign a raw hash (32 bytes)
     * @param {Uint8Array} hash - The hash to sign
     * @returns {Promise<Uint8Array>} - The signature
     */
    async signHash(hash) {
      // Convert hash to base64url for transmission
      const hashBase64 = uint8ArrayToBase64Url(hash);

      const result = await callSnap('koinos_signMessage', {
        message: hashBase64,
        address: this.address,
      });

      // Convert base64url signature back to Uint8Array
      return base64UrlToUint8Array(result.signature);
    }

    /**
     * Sign a message (will be hashed first)
     * @param {string} message - The message to sign
     * @returns {Promise<Uint8Array>} - The signature
     */
    async signMessage(message) {
      const result = await callSnap('koinos_signMessage', {
        message: message,
        address: this.address,
      });

      return base64UrlToUint8Array(result.signature);
    }

    /**
     * Sign a transaction (koilib compatible)
     * @param {Object} transaction - The transaction object with header and id
     * @param {Object} abis - Optional ABIs (not used, for koilib compatibility)
     * @returns {Promise<Object>} - The transaction with signature added
     */
    async signTransaction(transaction, abis) {
      // Get the transaction ID - koilib may use hex (0x...) or base64url format
      let txId = transaction.id;

      // If hex format, convert to base64url for the Snap
      if (typeof txId === 'string' && txId.startsWith('0x')) {
        // Convert hex to bytes, then to base64url
        const hexStr = txId.slice(2);
        const bytes = new Uint8Array(hexStr.length / 2);
        for (let i = 0; i < bytes.length; i++) {
          bytes[i] = parseInt(hexStr.substr(i * 2, 2), 16);
        }
        txId = uint8ArrayToBase64Url(bytes);
      }

      const result = await callSnap('koinos_signTransaction', {
        transaction: { ...transaction, id: txId },
        address: this.address,
      });

      // koilib expects the transaction to be mutated in place
      // Only add the new signature, don't replace the whole signatures array
      if (result.signatures && result.signatures.length > 0) {
        if (!transaction.signatures) {
          transaction.signatures = [];
        }
        // Add only new signatures (the last one from result)
        const newSig = result.signatures[result.signatures.length - 1];
        transaction.signatures.push(newSig);
      }

      // Return the mutated transaction (koilib expects the same object reference)
      return transaction;
    }

    /**
     * Prepare a transaction (get nonce, set payer, etc.)
     * This is typically handled by the provider/koilib
     */
    async prepareTransaction(transaction) {
      if (!transaction.header) {
        transaction.header = {};
      }

      // Ensure sufficient rc_limit for complex operations like swaps
      // KoinDX sends 100M but swaps cost ~216M RC
      const MIN_RC_LIMIT = '1000000000'; // 1 billion (10 KOIN worth of mana)
      const currentRcLimit = transaction.header.rc_limit
        ? BigInt(transaction.header.rc_limit)
        : BigInt(0);

      if (currentRcLimit < BigInt(MIN_RC_LIMIT)) {
        transaction.header.rc_limit = MIN_RC_LIMIT;
        console.log('[Kondor Snap] Increased rc_limit to', MIN_RC_LIMIT);
      }

      // Set payer if not set
      if (!transaction.header.payer) {
        transaction.header.payer = this.address;
      }

      // Get nonce if not set
      if (!transaction.header.nonce && this.provider) {
        const nonce = await this.provider.getNonce(this.address);
        transaction.header.nonce = nonce;
      }

      return transaction;
    }

    /**
     * Send a transaction to the network
     * Signs the transaction and submits via direct RPC
     */
    async sendTransaction(transaction, options = {}) {
      console.log('sendTransaction input:', transaction);

      // Ensure sufficient rc_limit for complex operations like swaps
      // KoinDX sends 100M but swaps cost ~216M RC
      const MIN_RC_LIMIT = '1000000000'; // 1 billion (10 KOIN worth of mana)
      const currentRcLimit = transaction.header?.rc_limit
        ? BigInt(transaction.header.rc_limit)
        : BigInt(0);

      if (currentRcLimit < BigInt(MIN_RC_LIMIT)) {
        console.log('[Kondor Snap] rc_limit too low:', currentRcLimit.toString(), '- increasing to', MIN_RC_LIMIT);

        // First, verify our encoding by computing ID with original rc_limit
        const verifyId = await computeTransactionId(transaction.header);
        console.log('[Kondor Snap] Verification - our computed ID with original rc_limit:', verifyId);
        console.log('[Kondor Snap] Verification - original transaction ID:', transaction.id);
        console.log('[Kondor Snap] Verification - IDs match:', verifyId === transaction.id);

        // Now increase rc_limit and recompute
        transaction.header.rc_limit = MIN_RC_LIMIT;

        // Recompute transaction ID since we changed the header
        const newTxId = await computeTransactionId(transaction.header);
        console.log('[Kondor Snap] Recomputed transaction ID:', newTxId, '(was:', transaction.id, ')');
        transaction.id = newTxId;
      }

      // Sign the transaction (mutates transaction.signatures)
      await this.signTransaction(transaction);

      console.log('After signing, signatures:', transaction.signatures);

      // Use the (possibly recomputed) transaction ID
      let txId = transaction.id;
      console.log('Transaction ID:', txId);

      // Convert operations - entry_point should be number
      const rpcOperations = transaction.operations.map(op => {
        if (op.call_contract) {
          return {
            call_contract: {
              contract_id: op.call_contract.contract_id,
              entry_point: typeof op.call_contract.entry_point === 'string'
                ? parseInt(op.call_contract.entry_point)
                : op.call_contract.entry_point,
              args: op.call_contract.args,
            }
          };
        }
        return op;
      });

      const rpcTransaction = {
        id: txId,
        header: {
          chain_id: transaction.header.chain_id,
          rc_limit: String(transaction.header.rc_limit),
          nonce: transaction.header.nonce,
          operation_merkle_root: transaction.header.operation_merkle_root,
          payer: transaction.header.payer,
        },
        operations: rpcOperations,
        signatures: transaction.signatures,
      };

      const rpcBody = {
        jsonrpc: '2.0',
        method: 'chain.submit_transaction',
        params: {
          transaction: rpcTransaction,
          broadcast: options.broadcast !== false,
        },
        id: Date.now(),
      };
      console.log('Full RPC request:', JSON.stringify(rpcBody, null, 2));

      // Multiple RPC endpoints for fallback (mainnet) - HTTPS only
      const rpcUrls = [
        'https://api.koinosblocks.com',
        'https://api.koinos.io',
      ];

      // Try each RPC until one succeeds
      let lastError = null;
      for (const rpcUrl of rpcUrls) {
        try {
          console.log('Trying RPC:', rpcUrl);
          const response = await fetch(rpcUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(rpcBody),
          });

          const result = await response.json();
          console.log('RPC result from', rpcUrl, ':', result);

          if (result.error) {
            // Check if it's a "real" error vs RPC issue
            const errMsg = result.error.message || '';
            if (errMsg.includes('cannot access system space') ||
                errMsg.includes('Unable to translate')) {
              // RPC issue, try next
              lastError = result.error;
              continue;
            }
            // Business logic error (like "cannot transfer to self") - return it
            throw new Error(JSON.stringify(result.error));
          }

          return { transaction, receipt: result.result?.receipt };
        } catch (e) {
          console.log('RPC failed:', rpcUrl, e.message);
          lastError = e;
          continue;
        }
      }

      // All RPCs failed
      throw lastError || new Error('All RPC endpoints failed');
    }
  }

  // Helper: hex string to bytes
  function hexToBytes(hex) {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    }
    return bytes;
  }

  /**
   * Provider class that wraps Snap network functionality
   * Compatible with koilib's Provider interface
   */
  class SnapProvider {
    constructor() {
      this.rpcNodes = [];
    }

    /**
     * Make an RPC call to the Koinos network
     */
    async call(method, params) {
      // For now, we'll make direct RPC calls
      // The Snap has network access permission
      const network = await callSnap('koinos_getNetwork');
      const rpcUrl = network.rpcNodes[0];

      const response = await fetch(rpcUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          method: method,
          params: params,
          id: Date.now(),
        }),
      });

      const result = await response.json();
      if (result.error) {
        throw new Error(result.error.message || 'RPC error');
      }
      return result.result;
    }

    /**
     * Get account nonce
     */
    async getNonce(address) {
      const result = await this.call('chain.get_account_nonce', { account: address });
      return result.nonce || '0';
    }

    /**
     * Get account RC (resource credits)
     */
    async getAccountRc(address) {
      const result = await this.call('chain.get_account_rc', { account: address });
      return result.rc || '0';
    }

    /**
     * Get chain info
     */
    async getChainId() {
      const network = await callSnap('koinos_getNetwork');
      return network.chainId;
    }

    /**
     * Get head info
     */
    async getHeadInfo() {
      return await this.call('chain.get_head_info', {});
    }

    /**
     * Submit a transaction
     */
    async sendTransaction(transaction, broadcast = true) {
      return await this.call('chain.submit_transaction', {
        transaction: transaction,
        broadcast: broadcast,
      });
    }

    /**
     * Read a contract
     */
    async readContract(operation) {
      return await this.call('chain.read_contract', operation);
    }

    /**
     * Get transaction receipt
     */
    async getTransactionReceipt(transactionId) {
      return await this.call('transaction_store.get_transactions_by_id', {
        transaction_ids: [transactionId],
      });
    }
  }

  // Utility functions for base64url encoding/decoding
  function uint8ArrayToBase64Url(bytes) {
    const base64 = btoa(String.fromCharCode(...bytes));
    return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function base64UrlToUint8Array(base64url) {
    const base64 = base64url.replace(/-/g, '+').replace(/_/g, '/');
    const padding = '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(base64 + padding);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  // Base58 alphabet (Bitcoin style)
  const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

  // Decode base58 string to bytes (standard implementation)
  function decodeBase58(str) {
    if (str.length === 0) return new Uint8Array(0);

    // Count leading '1's (zeros in base58)
    let leadingZeros = 0;
    for (let i = 0; i < str.length && str[i] === '1'; i++) {
      leadingZeros++;
    }

    // Allocate enough space for the result
    const size = Math.ceil(str.length * 733 / 1000) + 1; // log(58) / log(256) ≈ 0.733
    const bytes = new Uint8Array(size);

    for (const char of str) {
      let carry = BASE58_ALPHABET.indexOf(char);
      if (carry === -1) throw new Error('Invalid base58 character: ' + char);

      for (let j = size - 1; j >= 0; j--) {
        carry += 58 * bytes[j];
        bytes[j] = carry % 256;
        carry = Math.floor(carry / 256);
      }
    }

    // Skip leading zeros in the byte array
    let start = 0;
    while (start < bytes.length && bytes[start] === 0) {
      start++;
    }

    // Combine leading zeros with decoded bytes
    const result = new Uint8Array(leadingZeros + (bytes.length - start));
    // Leading zeros are already 0 in a new Uint8Array
    result.set(bytes.subarray(start), leadingZeros);

    return result;
  }

  // Decode base58 address - koilib uses full 25 bytes including checksum
  function decodeBase58Address(address) {
    const decoded = decodeBase58(address);
    // koilib includes all 25 bytes: version (1) + payload (20) + checksum (4)
    return decoded;
  }

  // Encode a varint (protobuf)
  function encodeVarint(value) {
    const bytes = [];
    let v = value;
    while (v > 0x7f) {
      bytes.push((v & 0x7f) | 0x80);
      v >>>= 7;
    }
    bytes.push(v & 0x7f);
    return new Uint8Array(bytes.length > 0 ? bytes : [0]);
  }

  // Encode a uint64 as varint (BigInt support for large values)
  function encodeUint64(value) {
    const bigValue = BigInt(value);
    const bytes = [];
    let v = bigValue;
    while (v > 0x7fn) {
      bytes.push(Number(v & 0x7fn) | 0x80);
      v >>= 7n;
    }
    bytes.push(Number(v & 0x7fn));
    return new Uint8Array(bytes);
  }

  // Encode a length-delimited protobuf field
  function encodeLengthDelimited(fieldNumber, data) {
    const tag = (fieldNumber << 3) | 2;
    const length = encodeVarint(data.length);
    const result = new Uint8Array(1 + length.length + data.length);
    result[0] = tag;
    result.set(length, 1);
    result.set(data, 1 + length.length);
    return result;
  }

  // Encode a varint protobuf field
  function encodeVarintField(fieldNumber, value) {
    const tag = (fieldNumber << 3) | 0;
    const varint = encodeUint64(value);
    const result = new Uint8Array(1 + varint.length);
    result[0] = tag;
    result.set(varint, 1);
    return result;
  }

  // Encode transaction header to protobuf bytes
  function encodeTransactionHeader(header) {
    const parts = [];

    // Field 1: chain_id (bytes) - base64url encoded
    if (header.chain_id) {
      const chainIdBytes = base64UrlToUint8Array(header.chain_id);
      parts.push(encodeLengthDelimited(1, chainIdBytes));
    }

    // Field 2: rc_limit (uint64)
    if (header.rc_limit) {
      parts.push(encodeVarintField(2, header.rc_limit));
    }

    // Field 3: nonce (bytes) - base64url encoded
    if (header.nonce) {
      const nonceBytes = base64UrlToUint8Array(header.nonce);
      parts.push(encodeLengthDelimited(3, nonceBytes));
    }

    // Field 4: operation_merkle_root (bytes) - base64url encoded
    if (header.operation_merkle_root) {
      const merkleBytes = base64UrlToUint8Array(header.operation_merkle_root);
      parts.push(encodeLengthDelimited(4, merkleBytes));
    }

    // Field 5: payer (bytes) - base58 address (koilib uses full 25 bytes with checksum)
    if (header.payer) {
      const payerBytes = decodeBase58Address(header.payer);
      parts.push(encodeLengthDelimited(5, payerBytes));
    }

    // Field 6: payee (bytes) - base58 address, if present
    if (header.payee) {
      const payeeBytes = decodeBase58Address(header.payee);
      parts.push(encodeLengthDelimited(6, payeeBytes));
    }

    // Concatenate all parts
    const totalLength = parts.reduce((sum, p) => sum + p.length, 0);
    const result = new Uint8Array(totalLength);
    let offset = 0;
    for (const part of parts) {
      result.set(part, offset);
      offset += part.length;
    }
    return result;
  }

  // Compute transaction ID from header (SHA256 with multihash prefix)
  async function computeTransactionId(header) {
    console.log('[Kondor Snap] Computing transaction ID for header:', JSON.stringify(header, null, 2));

    const headerBytes = encodeTransactionHeader(header);
    console.log('[Kondor Snap] Encoded header bytes:', Array.from(headerBytes).map(b => b.toString(16).padStart(2, '0')).join(''));
    console.log('[Kondor Snap] Header bytes length:', headerBytes.length);

    const hashBuffer = await crypto.subtle.digest('SHA-256', headerBytes);
    const hashBytes = new Uint8Array(hashBuffer);

    // Add multihash prefix: 0x12 (sha256) + 0x20 (32 bytes)
    const multihash = new Uint8Array(2 + hashBytes.length);
    multihash[0] = 0x12; // sha256
    multihash[1] = 0x20; // 32 bytes
    multihash.set(hashBytes, 2);

    // Return as hex string with 0x prefix
    return '0x' + Array.from(multihash).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  // The main Kondor compatibility object
  const kondor = {
    _connected: false,
    _provider: null,

    /**
     * Check if Kondor (Snap) is available
     */
    isInstalled() {
      return typeof window.ethereum !== 'undefined';
    },

    /**
     * Connect to the Snap and get accounts
     * @param {Object} options - Connection options
     * @returns {Promise<Array>} - Array of account objects
     */
    async getAccounts(options = {}) {
      try {
        console.log('[Kondor Snap] getAccounts called');

        // Ensure we're connected to the Snap
        if (!this._connected) {
          console.log('[Kondor Snap] Connecting to Snap...');
          await connectSnap();
          this._connected = true;
          console.log('[Kondor Snap] Connected!');
        }

        const result = await callSnap('koinos_getAccounts');
        console.log('[Kondor Snap] Got accounts:', result);

        if (!result.accounts || result.accounts.length === 0) {
          console.log('[Kondor Snap] No accounts found, creating one...');
          // Auto-create first account if none exist
          const newAccount = await callSnap('koinos_createAccount', { name: 'Account 1' });
          console.log('[Kondor Snap] Created account:', newAccount);
          return [{
            name: newAccount.name || 'Account 1',
            address: newAccount.address,
            signers: [{ name: newAccount.name || 'Account 1', address: newAccount.address }],
          }];
        }

        // Transform to Kondor's account format
        return result.accounts.map(account => ({
          name: account.name || 'Account',
          address: account.address,
          signers: [{ name: account.name || 'Account', address: account.address }],
        }));
      } catch (error) {
        console.error('[Kondor Snap] getAccounts error:', error);
        throw error;
      }
    },

    /**
     * Get a signer for the specified address
     * @param {string} address - The address to get a signer for
     * @param {Object} options - Signer options
     * @returns {Promise<SnapSigner>} - A signer instance
     */
    async getSigner(address, options = {}) {
      // Ensure we're connected
      if (!this._connected) {
        await connectSnap();
        this._connected = true;
      }

      // Get all accounts to find the one matching this address
      const result = await callSnap('koinos_getAccounts');
      const account = result.accounts.find(acc => acc.address === address);

      if (!account) {
        throw new Error(`Account not found for address: ${address}`);
      }

      const signer = new SnapSigner(
        account.address,
        account.publicKey,
        account.index
      );

      // Attach provider if available
      signer.provider = this.provider;

      return signer;
    },

    /**
     * Get the provider instance
     */
    get provider() {
      if (!this._provider) {
        this._provider = new SnapProvider();
      }
      return this._provider;
    },

    /**
     * Request permissions (compatibility method)
     * In the Snap version, this just ensures connection
     */
    async requestPermissions(permissions = []) {
      if (!this._connected) {
        await connectSnap();
        this._connected = true;
      }
      return true;
    },

    /**
     * Sign and send a transaction
     * Convenience method that combines signing and broadcasting
     */
    async signAndSendTransaction(transaction, signerAddress) {
      const signer = await this.getSigner(signerAddress);
      const signedTx = await signer.signTransaction(transaction);
      return await this.provider.sendTransaction(signedTx);
    },
  };

  // Expose kondor globally (force override for injection into existing dApps)
  const existingKondor = window.kondor;
  window.kondor = kondor;

  if (existingKondor) {
    console.log('🔌 Kondor compatibility layer REPLACED existing kondor (Koinos MetaMask Snap)');
  } else {
    console.log('🔌 Kondor compatibility layer loaded (Koinos MetaMask Snap)');
  }

  // Mark as snap-injected for detection
  window.kondor._isSnapWallet = true;
  window.kondor._stub = false;
  window.kondor._loading = false;

  // Dispatch event to signal Kondor is ready (some dApps may listen for this)
  window.dispatchEvent(new CustomEvent('kondor#initialized'));
  window.dispatchEvent(new CustomEvent('kondorReady'));
  document.dispatchEvent(new CustomEvent('kondor#initialized'));
  document.dispatchEvent(new CustomEvent('kondorReady'));

  // Debug: Log ALL postMessage traffic to understand the flow
  window.addEventListener('message', (event) => {
    if (event.data && (event.data.id || event.data.command)) {
      console.log('[Kondor Snap DEBUG] Message received:', {
        data: event.data,
        source: event.source === window ? 'same-window' : 'other',
        origin: event.origin,
      });
    }
  }, true);  // Use capture phase to see messages first

  // Intercept postMessage to understand what kondor-js sends
  const originalPostMessage = window.postMessage.bind(window);
  window.postMessage = function(message, targetOrigin, transfer) {
    if (message && (message.command || message.id)) {
      console.log('[Kondor Snap DEBUG] postMessage called:', message);
    }
    return originalPostMessage(message, targetOrigin, transfer);
  };

  // Listen for kondor-js postMessage communication
  // kondor-js library sends messages via postMessage expecting Kondor extension to respond
  window.addEventListener('message', async (event) => {
    // Only handle messages from the same window
    if (event.source !== window) return;

    const message = event.data;

    // Check if it's a Kondor message (has 'to' field targeting popup, content, or background)
    if (!message || !message.id || !message.command) return;
    if (message.to !== 'popup' && message.to !== 'content' && message.to !== 'background') return;

    console.log('[Kondor Snap] Received postMessage:', message.command, message.args);

    try {
      let result;

      switch (message.command) {
        case 'getAccounts':
          result = await kondor.getAccounts();
          break;

        case 'getSigner':
          // getSigner is typically called with address
          result = await kondor.getSigner(message.args?.address);
          break;

        case 'signHash':
          const signer = await kondor.getSigner(message.args?.address);
          result = await signer.signHash(message.args?.hash);
          break;

        case 'signMessage':
          const msgSigner = await kondor.getSigner(message.args?.address);
          result = await msgSigner.signMessage(message.args?.message);
          break;

        case 'signTransaction':
          const txSigner = await kondor.getSigner(message.args?.signerAddress);
          result = await txSigner.signTransaction(message.args?.transaction, message.args?.abis);
          break;

        case 'sendTransaction':
          const sendSigner = await kondor.getSigner(message.args?.signerAddress);
          result = await sendSigner.sendTransaction(message.args?.transaction, message.args?.options);
          break;

        case 'prepareTransaction':
          const prepSigner = await kondor.getSigner(message.args?.signerAddress);
          result = await prepSigner.prepareTransaction(message.args?.transaction);
          break;

        // Signer commands with signer: prefix (kondor-js style)
        case 'signer:signHash':
          const shSigner = await kondor.getSigner(message.args?.signerAddress);
          result = await shSigner.signHash(message.args?.hash);
          break;

        case 'signer:signMessage':
          const smSigner = await kondor.getSigner(message.args?.signerAddress);
          result = await smSigner.signMessage(message.args?.message);
          break;

        case 'signer:signTransaction':
          const stSigner = await kondor.getSigner(message.args?.signerAddress);
          result = await stSigner.signTransaction(message.args?.transaction, message.args?.abis);
          break;

        case 'signer:sendTransaction':
          const ssSigner = await kondor.getSigner(message.args?.signerAddress);
          result = await ssSigner.sendTransaction(message.args?.transaction, message.args?.options);
          break;

        case 'signer:prepareTransaction':
          const spSigner = await kondor.getSigner(message.args?.signerAddress);
          result = await spSigner.prepareTransaction(message.args?.transaction);
          break;

        case 'ping':
          result = { status: 'ok' };
          break;

        // Provider commands (sent to 'background')
        case 'provider:getChainId':
          result = await kondor.provider.getChainId();
          break;

        case 'provider:getHeadInfo':
          result = await kondor.provider.getHeadInfo();
          break;

        case 'provider:call':
          result = await kondor.provider.call(message.args?.method, message.args?.params);
          break;

        case 'provider:readContract':
          result = await kondor.provider.readContract(message.args);
          break;

        case 'provider:getNonce':
          result = await kondor.provider.getNonce(message.args?.address);
          break;

        case 'provider:getAccountRc':
          result = await kondor.provider.getAccountRc(message.args?.address);
          break;

        case 'provider:sendTransaction':
          result = await kondor.provider.sendTransaction(message.args?.transaction, message.args?.broadcast);
          break;

        default:
          console.log('[Kondor Snap] Unknown command:', message.command);
          return; // Don't respond to unknown commands
      }

      // Send response back (matching kondor-js expected format)
      console.log('[Kondor Snap] Preparing response for:', message.command, 'result:', result);

      // Try multiple response formats since we're not sure exactly what kondor-js expects
      const responses = [
        { id: message.id, result: result },  // Minimal
        { id: message.id, result: result, from: 'popup' },  // With from
        { id: message.id, result: result, from: 'background' },  // From background
      ];

      responses.forEach((response, index) => {
        setTimeout(() => {
          window.postMessage(response, '*');
          console.log(`[Kondor Snap] Sent response variant ${index}:`, response);
        }, index * 5);
      });

    } catch (error) {
      console.error('[Kondor Snap] Error handling command:', message.command, error);
      // Send error response
      window.postMessage({
        id: message.id,
        error: error.message || 'Unknown error',
        from: 'popup',
      }, '*');
    }
  });

  // Also expose for ES module usage
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = kondor;
  }
})();
