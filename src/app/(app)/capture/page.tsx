import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/access";
import { getCaptureHistory, getCaptureOptions } from "@/lib/actions/capture";
import { CaptureScreen } from "./capture-screen";

export const metadata: Metadata = {
  title: "Capture · AndX Board",
};

export default async function CapturePage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");

  // Both are already scoped to the viewer, so the page adds no query of its own.
  const [options, history] = await Promise.all([getCaptureOptions(), getCaptureHistory(10)]);

  return (
    <CaptureScreen
      projects={options.ok ? options.data : []}
      history={history.ok ? history.data : []}
    />
  );
}
