import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getViewer } from "@/lib/access";
import { getProjectTree } from "@/lib/queries";
import { QuickCaptureProvider } from "@/components/capture/QuickCapture";
import { Sidebar } from "./Sidebar";
import type { TreeNode } from "./ProjectTree";

/**
 * Wraps every signed-in page. Loads the viewer's visible project tree once here
 * rather than per page, so the sidebar is consistent across navigations.
 */
export async function AppShell({ children }: { children: React.ReactNode }) {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");

  // A user who has not finished the tour is sent through it first.
  if (!viewer.onboardedAt) redirect("/onboarding");

  const [tree, org, unreadCount] = await Promise.all([
    getProjectTree(viewer),
    db.org.findUniqueOrThrow({
      where: { id: viewer.orgId },
      select: { name: true },
    }),
    db.notification.count({ where: { userId: viewer.id, readAt: null } }),
  ]);

  return (
    // Mounted here rather than in the root layout so Cmd/Ctrl+K capture is
    // available on every signed-in page but never on the auth screens.
    <QuickCaptureProvider>
      <div className="flex min-h-dvh">
        <Sidebar
          tree={tree as unknown as TreeNode[]}
          viewer={{ name: viewer.name, email: viewer.email, orgRole: viewer.orgRole }}
          orgName={org.name}
          unreadCount={unreadCount}
        />
        <main className="min-w-0 flex-1">{children}</main>
      </div>
    </QuickCaptureProvider>
  );
}
