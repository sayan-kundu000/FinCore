/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async rewrites() {
    const apiOrigin = process.env.INTERNAL_API_ORIGIN || 'http://127.0.0.1:4000';
    return [
      {
        source: '/api/v1/:path*',
        destination: `${apiOrigin}/api/v1/:path*`,
      },
      {
        source: '/backend-health',
        destination: `${apiOrigin}/health`,
      },
    ];
  },
};

export default nextConfig;
