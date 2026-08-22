import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/access";
import { getDeliveryPulse } from "@/lib/queries";
import { PulseScreen } from "./pulse-screen";

export const metadata: Metadata = { title: "Delivery pulse — AndX Board" };

export default async function PulsePage() {
  const viewer = await getViewer();
  if (!viewer) redirect(`/login?callbackUrl=${encodeURIComponent("/pulse")}`);

  const pulse = await getDeliveryPulse(viewer);

  return (
    <PulseScreen
      data={{
        ...pulse,
        generatedAt: pulse.generatedAt.toISOString(),
        sprints: pulse.sprints.map((sprint) => ({
          ...sprint,
          startDate: sprint.startDate.toISOString(),
          endDate: sprint.endDate.toISOString(),
        })),
        attention: pulse.attention.map((ticket) => ({
          ...ticket,
          dueDate: ticket.dueDate?.toISOString() ?? null,
          lastActivityAt: ticket.lastActivityAt.toISOString(),
        })),
      }}
    />
  );
}
