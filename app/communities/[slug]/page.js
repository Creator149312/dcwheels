import { permanentRedirect } from "next/navigation";

export default async function LegacyCommunityPage({ params }) {
  const { slug } = await params;
  permanentRedirect(`/c/${encodeURIComponent(slug)}`);
}
