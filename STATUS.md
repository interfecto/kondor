# Koinos MetaMask Snap - Project Status

> **⚠️ DISCLAIMER - EARLY BETA SOFTWARE ⚠️**
>
> This software is in **early beta** and has **NOT been audited or formally reviewed**.
>
> - **USE AT YOUR OWN RISK** - This code may contain bugs, security vulnerabilities, or unexpected behavior
> - **DO NOT USE WITH SIGNIFICANT FUNDS** - Only use with small amounts you can afford to lose
> - **NOT PRODUCTION READY** - This is experimental software for testing and development purposes
> - **NO WARRANTY** - This software is provided "as is" without warranty of any kind
>
> By using this software, you acknowledge that you understand these risks and accept full responsibility for any loss of funds or other damages that may occur.

---

## Overview

A MetaMask Snap that enables Koinos blockchain support within MetaMask Flask, along with a Chrome extension that provides Kondor wallet API compatibility for existing Koinos dApps.

## Accomplishments

### 1. MetaMask Snap (Core Wallet)

**Location:** `packages/snap/`

**Features:**
- Derives Koinos accounts from MetaMask seed phrase (BIP-44, coin type 659)
- Signs messages and transactions
- Supports mainnet and Harbinger testnet
- Home page UI showing account info and mana balance
- Secure key storage within MetaMask's encrypted vault

**Supported RPC Methods:**
| Method | Description |
|--------|-------------|
| `koinos_getAccounts` | Get list of accounts with addresses and public keys |
| `koinos_createAccount` | Create a new derived account |
| `koinos_getNetwork` | Get current network (mainnet/harbinger) |
| `koinos_setNetwork` | Switch between networks |
| `koinos_signMessage` | Sign an arbitrary message |
| `koinos_signTransaction` | Sign a transaction (returns signatures) |
| `koinos_sendTransaction` | Sign and broadcast a transaction |

**Home Page:**
- Displays network name
- Shows all accounts with addresses
- Fetches and displays mana (RC) balance
- Links to block explorer

### 2. Kondor Compatibility Layer (Chrome Extension)

**Location:** `packages/snap/extension/`

**Purpose:** Allows existing Koinos dApps (built for Kondor wallet) to work with our MetaMask Snap without code changes.

**Files:**
- `manifest.json` - Chrome extension manifest (v3)
- `inject.js` - Content script that injects kondor-compat.js
- `kondor-compat.js` - Full Kondor API implementation
- `background.js` - Service worker for extension messages

**Supported dApps:**
- KoinDX (https://app.koindx.com)
- Kollection (https://kollection.app)
- BurnKoin (https://burnkoin.com)
- KAP Domains (https://kap.domains)

**Implemented Commands:**
```
getAccounts, getSigner, signHash, signMessage, signTransaction,
sendTransaction, prepareTransaction, ping

signer:signHash, signer:signMessage, signer:signTransaction,
signer:sendTransaction, signer:prepareTransaction

provider:getChainId, provider:getHeadInfo, provider:call,
provider:readContract, provider:getNonce, provider:getAccountRc,
provider:sendTransaction
```

### 3. KoinDX Integration Status

**Working:**
- Wallet detection and connection
- Account selection
- Reading chain ID
- Transaction building
- Transaction signing
- Transaction submission

**Fixed Issues:**
- ✅ **"insufficient rc" error resolved** - KoinDX swaps now work! The snap automatically increases `rc_limit` from 100M to 1B in `sendTransaction()` when dApps send low values. The transaction ID is recomputed using a custom protobuf encoder (matching koilib's format) before signing, ensuring valid signatures.

**Technical Details:**
- Implemented Base58 decoder for Koinos addresses
- Implemented protobuf encoder for transaction headers
- Transaction ID = SHA256 multihash of serialized header
- Address encoding uses full 25 bytes (including checksum) to match koilib

**Note:** KoinDX's "Free Mana" sponsorship (payer delegation) is not supported. Users must have sufficient mana in their own account (~10 KOIN worth for swaps).

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                     Koinos dApp (KoinDX)                    │
│                    Uses kondor-js library                   │
└─────────────────────────────────────────────────────────────┘
                              │
                              │ postMessage
                              ▼
┌─────────────────────────────────────────────────────────────┐
│              Chrome Extension (Kondor Bridge)               │
│  ┌─────────────────────────────────────────────────────┐   │
│  │              kondor-compat.js                        │   │
│  │  - Exposes window.kondor API                        │   │
│  │  - Handles postMessage from kondor-js               │   │
│  │  - Translates calls to MetaMask Snap                │   │
│  └─────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
                              │
                              │ wallet_invokeSnap
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                   MetaMask Flask                            │
│  ┌─────────────────────────────────────────────────────┐   │
│  │               Koinos Snap                            │   │
│  │  - Derives keys from seed (BIP-44)                  │   │
│  │  - Signs transactions                                │   │
│  │  - Manages account state                            │   │
│  │  - Displays home page UI                            │   │
│  └─────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
                              │
                              │ JSON-RPC
                              ▼
┌─────────────────────────────────────────────────────────────┐
│                 Koinos Blockchain                           │
│            (api.koinos.io / api.koinosblocks.com)          │
└─────────────────────────────────────────────────────────────┘
```

## Installation & Usage

### Running the Snap

```bash
cd packages/snap
npm install
npm run build
npm start  # Serves on http://localhost:8080
```

### Installing the Chrome Extension

1. Go to `chrome://extensions`
2. Enable "Developer mode"
3. Click "Load unpacked"
4. Select `packages/snap/extension/` folder

### Testing

1. Install MetaMask Flask (not regular MetaMask)
2. Connect to snap at http://localhost:8080
3. Go to KoinDX or other supported dApp
4. Connect wallet - it will use the snap via Kondor compatibility layer

## Known Limitations

1. **Mana Sponsorship:** Free mana / payer delegation not implemented (users need their own mana)
2. **Balance Display:** KOIN balance requires protobuf encoding (shows mana instead)
3. **Local Development:** Snap must run on localhost:8080
4. **MetaMask Flask:** Requires Flask version, not regular MetaMask

## Future Work

### High Priority
- [ ] Implement mana sponsorship (payer/payee delegation)
- [ ] Proper KOIN balance fetching with protobuf encoding
- [ ] Transaction confirmation UI with decoded operation details

### Medium Priority
- [ ] Support for VHP and other tokens
- [ ] Transaction history
- [ ] Multiple account management UI
- [ ] Network switching UI

### Low Priority
- [ ] Snap icon/branding
- [ ] Publish to npm for production snap ID
- [ ] Chrome Web Store publication for extension

## File Structure

```
packages/snap/
├── src/
│   ├── index.ts        # Main snap RPC handler + home page
│   ├── keyring.ts      # BIP-44 key derivation
│   ├── signer.ts       # Transaction signing
│   ├── rpc.ts          # Koinos RPC calls
│   ├── address.ts      # Address encoding
│   └── constants.ts    # Network configs
├── extension/
│   ├── manifest.json   # Chrome extension manifest
│   ├── inject.js       # Content script
│   ├── kondor-compat.js # Kondor API compatibility
│   └── background.js   # Service worker
├── public/
│   ├── kondor-compat.js # Source for extension
│   ├── send-tx.html    # Test transaction page
│   └── inject-kondor.html # Bookmarklet page (deprecated)
├── snap.manifest.json  # Snap manifest
└── package.json
```

## Contracts Reference

| Contract | Address | Purpose |
|----------|---------|---------|
| KOIN | `19GYjDBVXU7keLbYvMLazsGQn3GTWHjHkK` | Native token |
| KoinDX Router | `17e1q6Fh5RgnuA8K7v4KvXXH4k9qHgsT5s` | DEX swap router |

## Version History

- **v1.2.0** - Fixed "insufficient rc" error with full transaction ID recomputation
  - Implemented Base58 decoder and protobuf encoder
  - Automatically increases rc_limit from 100M to 1B for complex operations
  - Recomputes transaction ID to match koilib's format
  - KoinDX swaps now work successfully
- **v1.1.1** - Fixed rc_limit modification breaking signatures
- **v1.1.0** - Added signer:* and provider:* command handlers
- **v1.0.x** - Initial KoinDX integration, postMessage handling
- **v0.1.0** - Core snap functionality

---

*Last updated: January 16, 2025*
