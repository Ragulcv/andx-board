import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/access";
import { getCaptureOptions } from "@/lib/actions/capture";
import { CaptureScreen } from "./capture-screen";

export const metadata: Metadata = {
  title: "Capture · AndX Board",
};

export default async function CapturePage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");

  const options = await getCaptureOptions();
  return <CaptureScreen projects={options.ok ? options.data : []} />;
}
