import type { MetadataRoute } from "next";
import { db } from "@/db";
import { listCatalog } from "@/db/repo";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

/** Only published skills: a submitted report stays at its unlisted link. */
export default function sitemap(): MetadataRoute.Sitemap {
  const pages = ["", "/catalog", "/evidence", "/verify", "/methodology", "/submit", "/terms", "/privacy"].map((p) => ({ url: `${SITE_URL}${p}` }));
  return [...pages, ...listCatalog(db()).map((s) => ({ url: `${SITE_URL}/s/${s.slug}` }))];
}
