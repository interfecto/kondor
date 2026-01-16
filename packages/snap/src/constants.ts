/**
 * Koinos network configurations
 */
export const NETWORKS = {
  mainnet: {
    name: 'Koinos Mainnet',
    chainId: 'EiBZK_GGVP0H_fXVAM3j6EAuz3-B-l3ejxRSewi7qIBfSA==',
    rpcNodes: ['http://46.62.245.240:8081', 'https://api.koinos.io', 'https://api.koinosblocks.com'],
    explorer: 'https://koinosblocks.com/tx/',
  },
  harbinger: {
    name: 'Harbinger Testnet',
    chainId: 'EiBncD4pKRIQWco_WRqo5Q-xnXR7JuO3PtZv983mKdKHSQ==',
    rpcNodes: [
      'https://harbinger-api.koinos.io',
      'https://testnet.koinosblocks.com',
    ],
    explorer: 'https://harbinger.koinosblocks.com/tx/',
  },
} as const;

export type NetworkTag = keyof typeof NETWORKS;

/**
 * Koinos BIP-44 coin type
 * Derived from ASCII values of "koinos": 107+111+105+110+111+115 = 659
 */
export const KOINOS_COIN_TYPE = 659;
