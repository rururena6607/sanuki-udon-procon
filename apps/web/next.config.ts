import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // ワークスペースの @udon/* パッケージをトランスパイル対象にする。
  transpilePackages: ['@udon/engine', '@udon/server'],
  reactStrictMode: true,
};

export default nextConfig;
