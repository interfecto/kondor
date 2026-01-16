# Koinos MetaMask Snap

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

A MetaMask Snap that enables Koinos blockchain support within MetaMask Flask, along with a Chrome extension that provides Kondor wallet API compatibility for existing Koinos dApps.

## Features

- Derives Koinos accounts from MetaMask seed phrase (BIP-44, coin type 659)
- Signs messages and transactions
- Supports mainnet and Harbinger testnet
- Chrome extension provides Kondor API compatibility (works with KoinDX, Kollection, etc.)

## Quick Start

### Prerequisites

- [MetaMask Flask](https://metamask.io/flask/) (not regular MetaMask)
- Node.js 18+
- Chrome browser

### Installation

```bash
# Install dependencies
yarn install

# Build the snap
yarn build

# Start development server
yarn start  # Serves on http://localhost:8080
```

### Chrome Extension Setup

1. Go to `chrome://extensions`
2. Enable "Developer mode"
3. Click "Load unpacked"
4. Select `packages/snap/extension/` folder

### Testing

1. Open http://localhost:8080 and connect the snap to MetaMask Flask
2. Go to https://app.koindx.com or other supported dApp
3. Connect wallet - it will use the snap via Kondor compatibility layer

## Project Structure

```
packages/snap/
├── src/                 # Snap TypeScript source
│   ├── index.ts         # Main RPC handler
│   ├── keyring.ts       # BIP-44 key derivation
│   ├── signer.ts        # Transaction signing
│   └── ...
├── extension/           # Chrome extension (Kondor compatibility)
│   ├── kondor-compat.js # Kondor API implementation
│   ├── manifest.json    # Extension manifest
│   └── ...
└── snap.manifest.json   # Snap manifest
```

## Documentation

See [STATUS.md](STATUS.md) for detailed documentation, known limitations, and version history.

## License

MIT
