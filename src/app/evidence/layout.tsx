import type { Metadata } from "next";
import { PageFoot } from "@/components/PageFoot";

export const metadata: Metadata = {
  title: "Evidence",
  description: "Measured effect of AI agent skills per model: the same tasks with and without the skill, with token cost and confidence intervals.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return <><div className="wrap page">{children}</div><PageFoot /></>;
}
