import type { NextConfig } from "next";

// Storefront is mounted at the ROOT of jnac.online (Vercel experimentalServices
// routePrefix "/"). basePath is empty. Old /shop URLs 301 → root for SEO
// continuity; /widget, /survey, /refer redirect to the admin app at /center.
const basePath = process.env.SHOP_BASE_PATH ?? "";

const nextConfig: NextConfig = {
  basePath,
  env: { NEXT_PUBLIC_SHOP_BASE_PATH: basePath },
  experimental: {
    // Keep build-time static generation sequential so parallel routes do not
    // contend on Supabase's view query timeout during CI prerendering.
    cpus: 1,
    staticGenerationMaxConcurrency: 1,
  },
  images: {
    qualities: [55, 65, 75],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "owoedccmuqnzdtxvywgt.supabase.co",
        pathname: "/storage/v1/object/public/products/**",
      },
      {
        protocol: "https",
        hostname: "owoedccmuqnzdtxvywgt.supabase.co",
        pathname: "/storage/v1/object/public/products/seo/**",
      },
      {
        protocol: "https",
        hostname: "owoedccmuqnzdtxvywgt.supabase.co",
        pathname: "/storage/v1/object/public/product-groups/**",
      },
    ],
  },
  async headers() {
    return [
      {
        source: "/catalog-images/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        source: "/downloads/:path*",
        headers: [
          { key: "Content-Disposition", value: "attachment" },
          { key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" },
        ],
      },
    ];
  },
  async redirects() {
    return [
      // SEO continuity: the shop used to live under /shop.
      { source: "/shop", destination: "/", permanent: true },
      { source: "/shop/:path*", destination: "/:path*", permanent: true },
      // Canonicalize legacy/alternate CNC route onto /cnc-service.
      { source: "/services/cnc", destination: "/cnc-service", permanent: true },
      // The admin app (incl. embedded chat widget + customer links) moved to /center.
      { source: "/widget", destination: "/center/widget", permanent: false, basePath: false },
      { source: "/survey/:path*", destination: "/center/survey/:path*", permanent: false, basePath: false },
      { source: "/refer/:path*", destination: "/center/refer/:path*", permanent: false, basePath: false },
    ];
  },
};

export default nextConfig;
