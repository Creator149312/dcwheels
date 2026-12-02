import { cache } from "react";
import { permanentRedirect } from "next/navigation";
import { connectMongoDB } from "@/lib/mongodb";
import { resolveTagSlug } from "@components/actions/actions";

const getCachedTagSlug = cache((tagId) => resolveTagSlug(tagId));

export default async function LegacyTagRedirect({ params }) {
  const resolvedParams = await params;
  const tagId = decodeURIComponent(resolvedParams.tagId);

  await connectMongoDB();
  const { canonical } = await getCachedTagSlug(tagId);
  const query = (canonical || tagId).replace(/^#/, "");

  permanentRedirect(`/search?q=${encodeURIComponent(query)}`);
}
