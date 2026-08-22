import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { getViewer } from "@/lib/access";
import { isTrack, resolveTrack, type Track } from "@/lib/onboarding";
import { getVisibleProjects } from "@/lib/queries";
import { Tour, type TourAnswers } from "@/components/onboarding/Tour";

/**
 * Lives outside the (app) route group on purpose: AppShell redirects anyone
 * without `onboardedAt` here, so a page inside the group would loop forever.
 */
export const metadata = { title: "Welcome to AndX Board" };

/** `OnboardingProgress.answers` is untyped Json; narrow it rather than casting blind. */
function readAnswers(raw: unknown): TourAnswers {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const out: TourAnswers = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") out[key] = value;
    else if (Array.isArray(value) && value.every((v) => typeof v === "string")) {
      out[key] = value;
    }
  }
  return out;
}

export default async function OnboardingPage() {
  const viewer = await getViewer();
  if (!viewer) redirect("/login");
  // Finished users have no business here; the tour is a one-time thing.
  if (viewer.onboardedAt) redirect("/");

  const [progress, projects] = await Promise.all([
    db.onboardingProgress.findUnique({
      where: { userId: viewer.id },
      select: { track: true, answers: true },
    }),
    getVisibleProjects(viewer),
  ]);

  // Seeded or manually created accounts may have no progress row yet; derive the
  // track from their memberships rather than refusing to render.
  const track: Track = isTrack(progress?.track)
    ? progress.track
    : await resolveTrack(viewer);

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-10">
      <header className="mb-6 text-center">
        <p className="text-xs uppercase tracking-[0.2em] text-text-3">AndX Board</p>
        <h1 className="mt-2 text-xl font-semibold">
          {viewer.name ? `Welcome, ${viewer.name.split(" ")[0]}` : "Welcome"}
        </h1>
        <p className="mt-1 text-sm text-text-2">Two minutes, then you are in.</p>
      </header>

      <Tour
        track={track}
        projects={projects.map((p) => ({ id: p.id, name: p.name }))}
        initialAnswers={readAnswers(progress?.answers)}
      />
    </div>
  );
}
