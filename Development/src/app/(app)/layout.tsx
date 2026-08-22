import { AppShell } from "@/components/shell/AppShell";

/**
 * Route group for everything behind auth. Auth screens (/login, /invite, ...)
 * sit outside it so they render without the sidebar.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
