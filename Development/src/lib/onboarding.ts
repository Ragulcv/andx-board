import { ProjectRole } from "@/generated/prisma";
import { isOrgAdmin, type Viewer } from "@/lib/access";
import { db } from "@/lib/db";

/** The three shapes the tour comes in. */
export type Track = "dev" | "qa" | "admin";

const TRACKS: readonly Track[] = ["dev", "qa", "admin"];

export function isTrack(value: string | undefined | null): value is Track {
  return typeof value === "string" && (TRACKS as readonly string[]).includes(value);
}

/**
 * The track for someone with no recorded one.
 *
 * `OnboardingProgress` is written at invite acceptance, where `trackFor` in
 * actions/auth.ts picks the track from the invite's grants. Accounts created any
 * other way — the seed, a manual insert — have no row, so the same rule has to
 * be derivable from what is in the database: org admins get the tree tour,
 * anyone holding a QA seat on a project gets the QA tour, everyone else the dev
 * one. Reading only the org role here is what made a QA see the dev tour.
 */
export async function resolveTrack(viewer: Viewer): Promise<Track> {
  if (isOrgAdmin(viewer.orgRole)) return "admin";

  const qaSeat = await db.projectMember.findFirst({
    where: {
      userId: viewer.id,
      role: ProjectRole.QA,
      project: { orgId: viewer.orgId },
    },
    select: { id: true },
  });

  return qaSeat ? "qa" : "dev";
}
