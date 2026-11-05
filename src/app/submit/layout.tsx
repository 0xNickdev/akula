import { PageFoot } from "@/components/PageFoot";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <><div className="wrap page">{children}</div><PageFoot /></>;
}
