import type { MetadataRoute } from "next";
import { locales } from "@/i18n/config";
import { loadProducts } from "@/features/catalog/repository";
import { getCatalogDictionary } from "@/features/catalog/categories";

const base = (process.env.APP_URL?.trim() || "http://localhost:3000").replace(/\/+$/, "");

// Rebuilt at most hourly, so new and unpublished products show up without a redeploy.
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const cats = (await getCatalogDictionary("ru")).categories.items;
  const paths = ["", "/catalog", ...cats.map((c) => `/categories/${c.slug}`)];
  // Published, non-demo products only: demo data is never offered to search engines.
  const products = (await loadProducts().catch(() => [])).filter((p) => !p.isDemo).map((p) => `/products/${p.slug}`);
  return [...paths, ...products].flatMap((p) =>
    locales.map((l) => ({
      url: `${base}/${l}${p}`,
      changeFrequency: "weekly" as const,
      alternates: { languages: Object.fromEntries(locales.map((x) => [x, `${base}/${x}${p}`])) },
    })),
  );
}
