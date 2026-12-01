import TagsDirectoryClient from "./TagsDirectoryClient";

export const metadata = {
  title: "Tag Directory – Spinpapa",
  robots: { index: false, follow: true },
};

export default function TagsPage() {
  return <TagsDirectoryClient />;
}
