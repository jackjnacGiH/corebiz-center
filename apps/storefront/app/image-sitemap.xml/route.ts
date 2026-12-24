import { getAllProducts, getGroups } from "@/lib/products";
import { buildImageSitemapXml } from "@/lib/imageSitemap";

export const revalidate = 3600;

export async function GET(): Promise<Response> {
  const [products, groups] = await Promise.all([getAllProducts(), getGroups()]);
  const xml = buildImageSitemapXml(products, groups);
  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
