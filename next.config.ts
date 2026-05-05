import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Ensure wallet-adapter packages are properly transpiled and share the same React instance
  transpilePackages: [
    "@solana/wallet-adapter-react",
    "@solana/wallet-adapter-react-ui",
    "@solana/wallet-adapter-base",
    "@solana/wallet-adapter-wallets",
  ],

  webpack: (config, { isServer }) => {
    if (isServer) {
      // Only externalize heavy native/crypto libs that don't use React hooks.
      // Do NOT externalize wallet-adapter-react or wallet-adapter-react-ui —
      // they rely on React hooks and must share the bundled React instance.
      config.externals = [
        ...(Array.isArray(config.externals) ? config.externals : []),
        "@coral-xyz/anchor",
        "@solana/web3.js",
        "@solana/spl-token",
      ];
    }

    // Required for Solana/crypto packages in browser
    config.resolve = config.resolve || {};
    config.resolve.fallback = {
      ...config.resolve.fallback,
      fs: false,
      path: false,
      os: false,
      crypto: false,
    };

    return config;
  },
};

export default nextConfig;
