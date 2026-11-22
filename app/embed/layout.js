import { SegmentsProvider } from "@app/SegmentsContext";

export default function EmbedLayout({ children }) {
  return <SegmentsProvider>{children}</SegmentsProvider>;
}
