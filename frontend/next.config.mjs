/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async redirects() {
    // "Lab" was renamed "Compare"; keep old links working.
    return [{ source: "/lab", destination: "/compare", permanent: true }];
  },
};

export default nextConfig;
