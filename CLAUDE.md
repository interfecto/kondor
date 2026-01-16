# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Koinos MetaMask Snap - a blockchain wallet integration enabling Koinos support within MetaMask Flask. Allows users to manage Koinos accounts, sign messages, and broadcast transactions using their MetaMask seed phrase. Includes a Chrome extension providing Kondor wallet API compatibility so existing Koinos dApps work without modification.

## Commands

```bash
# Root monorepo commands (Yarn workspaces)
yarn install                        # Install all dependencies
yarn build                          # Build all packages
yarn start                          # Start snap dev server (localhost:8080)
yarn lint                           # Lint all packages

# From packages/snap/
npm run build                       # Compile TypeScript → dist/bundle.js
npm start                           # Watch mode development server
npm run test                        # Build + mm-snap eval
npm run lint                        # ESLint check
npm run build:clean                 # Clean + rebuild

# Verification
node test-address.mjs               # Verify address generation matches Kondor
```

## Architecture

### Snap Core (`packages/snap/src/`)

The snap handles 7 RPC methods: `koinos_getAccounts`, `koinos_createAccount`, `koinos_getNetwork`, `koinos_setNetwork`, `koinos_signMessage`, `koinos_signTransaction`, `koinos_sendTransaction`.

**Key modules:**
- `index.ts` - Main RPC handler + home page UI
- `keyring.ts` - BIP-44 key derivation (coin type 659, path: `m/44'/659'/{index}'/0/0`)
- `signer.ts` - Transaction/message signing with secp256k1 (65-byte signatures as Base64URL)
- `address.ts` - Bitcoin-style P2PKH address encoding (Base58Check)
- `rpc.ts` - Koinos blockchain JSON-RPC with node failover
- `constants.ts` - Network configs (mainnet/Harbinger chain IDs, RPC endpoints)

### Chrome Extension (`packages/snap/extension/`)

Provides Kondor wallet API compatibility layer:
- `kondor-compat.js` - Exposes `window.kondor` API, translates Kondor calls to MetaMask Snap
- `inject.js` - Content script that injects kondor-compat.js into page context
- `background.js` - Service worker for extension messages
- `manifest.json` - Chrome extension manifest v3 with permissions for KoinDX, Kollection, BurnKoin, KAP Domains

### Data Flow

```
dApp (uses kondor-js) → Chrome Extension (kondor-compat.js) → MetaMask Flask → Koinos Snap → Koinos Blockchain
```

## Development Setup

1. Install MetaMask Flask (not regular MetaMask)
2. `yarn install && yarn start` - Snap serves on localhost:8080
3. Load Chrome extension: `chrome://extensions` → Developer mode → Load unpacked → `packages/snap/extension/`
4. Connect snap at localhost:8080, then test with KoinDX or other supported dApps

## Key Technical Details

- **Key derivation** matches Kondor wallet exactly (BIP-44 coin type 659)
- **Signatures** are 65 bytes (recovery byte + r + s) encoded as Base64URL
- **Addresses** use Bitcoin P2PKH format: SHA256 → RIPEMD160 → version byte → checksum → Base58
- **Networks**: Mainnet uses `api.koinos.io`, Harbinger testnet uses `harbinger-api.koinos.io`

## Known Limitations

- Mana sponsorship (free mana / payer delegation) not implemented - KoinDX swaps fail with "insufficient rc"
- KOIN balance display requires protobuf encoding (currently shows mana instead)
- Requires MetaMask Flask, not regular MetaMask
