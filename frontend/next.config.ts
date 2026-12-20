import type {NextConfig} from 'next';
import path from 'path';
import { CONFIG } from './lib/config';

// В клиентскую сборку подставляем только публичный ключ выбранного сервиса.
const provider = process.env.NEXT_PUBLIC_GEO_CAPTCHA_PROVIDER;
const geoKey = provider === 'mapillary' ? process.env.NEXT_PUBLIC_MAPILLARY_CLIENT_TOKEN
  : provider === 'google' ? process.env.NEXT_PUBLIC_GOOGLE_MAPS_EMBED_KEY : '';

const nextConfig: NextConfig = {
  env: { GEO_CAPTCHA_PUBLIC_KEY: geoKey?.trim() || '' },
  reactStrictMode: true,
  // Фиксируем корень трейсинга на папке фронта, иначе при наличии lockfile выше
  // по дереву Next кладёт standalone-вывод (server.js) во вложенные подпапки.
  outputFileTracingRoot: path.join(__dirname),
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        port: '',
        pathname: '/**', // This allows any path under the hostname
      },
      {
        protocol: 'https',
        hostname: 'minotar.net',
        port: '',
        pathname: '/**',
      },
    ],
  },
  async rewrites() {
  return [
    {
      source:'/api/:path*',
      destination: CONFIG.api.internalUrl + '/api/:path*'
    }
  ]},
  output: 'standalone',
  transpilePackages: ['motion'],
  webpack: (config, {dev}) => {

    if (dev && process.env.DISABLE_HMR === 'true') {
      config.watchOptions = {
        ignored: /.*/,
      };
    }
    return config;
  },
};

export default nextConfig;
