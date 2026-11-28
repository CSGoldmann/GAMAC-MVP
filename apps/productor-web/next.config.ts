import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // El dominio compartido se importa como código TypeScript fuente (workspace:*).
  transpilePackages: ['@hortinexo/domain'],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
    ];
  },
};

export default nextConfig;
