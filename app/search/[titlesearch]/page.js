import { permanentRedirect } from "next/navigation";

export default async function Page({ params, searchParams }) {
  const resolvedParams = await params;
  const resolvedSearchParams = await searchParams;
  const queryParams = new URLSearchParams({ q: resolvedParams.titlesearch });
  const type = resolvedSearchParams?.type;
  const tab = resolvedSearchParams?.tab;

  if (typeof type === "string") {
    queryParams.set("type", type);
  } else if (typeof tab === "string") {
    queryParams.set("tab", tab);
  }

  permanentRedirect(`/search?${queryParams.toString()}`);
}

