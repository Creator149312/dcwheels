import { SegmentsProvider } from "@app/SegmentsContext";

export default function WheelsLayout({ children }) {
  return <SegmentsProvider>{children}</SegmentsProvider>;
}
