import type { Metadata } from "next";
import { PageFoot } from "@/components/PageFoot";

export const metadata: Metadata = {
  title: "Verify installed skills",
  description: "Check the agent skills on your machine against Akula reports. Only a hash leaves your machine.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <><div className="wrap page">{children}</div><PageFoot /></>;
}
