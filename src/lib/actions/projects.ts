"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  AccessError,
  isOrgAdmin,
  requireOrgAdmin,
  requireProjectManage,
  requireViewer,
} from "@/lib/access";
import { logActivity } from "@/lib/activity";
import {
  DEFAULT_COLUMNS,
  MAX_DEPTH,
  buildPath,
  deriveProjectKey,
} from "@/lib/projects";
import { ProjectRole } from "@/generated/prisma";

export type ActionResult<T = void> =
  | ({ ok: true } & (T extends void ? object : { data: T }))
  | { ok: false; error: string };

/** Turn a thrown AccessError into a result the client can render. */
async function guard<T>(fn: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    const data = await fn();
    return { ok: true, data } as ActionResult<T>;
  } catch (err) {
    if (err instanceof AccessError) return { ok: false, error: err.message };
    // The schemas above carry field-level messages ("Title is required"); without
    // this branch every one of them reached the user as "Something went wrong".
    if (err instanceof z.ZodError) {
      return { ok: false, error: err.issues[0]?.message ?? "Check the form" };
    }
    console.error(err);
    return { ok: false, error: "Something went wrong" };
  }
}

const createSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  parentId: z.string().nullable().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  description: z.string().trim().max(500).optional(),
});

export async function createProject(input: z.input<typeof createSchema>) {
  return guard(async () => {
    const parsed = createSchema.parse(input);
    const viewer = await requireViewer();

    let parentPath: string | null = null;
    let depth = 0;

    if (parsed.parentId) {
      // Creating a sub-project is a change to the parent, so it needs manage
      // rights on the parent rather than merely org membership.
      const { access } = await requireProjectManage(parsed.parentId, viewer);
      const parent = await db.project.findUniqueOrThrow({
        where: { id: access.projectId },
        select: { path: true, depth: true, archived: true },
      });
      if (parent.archived) throw new AccessError("Restore the parent before adding a sub-project");
      if (parent.depth + 1 > MAX_DEPTH) {
        throw new AccessError(`Projects cannot nest deeper than ${MAX_DEPTH} levels`);
      }
      parentPath = parent.path;
      depth = parent.depth + 1;
    } else if (!isOrgAdmin(viewer.orgRole)) {
      throw new AccessError("Only admins can create top-level projects");
    }

    const key = await deriveProjectKey(viewer.orgId, parsed.name);

    const project = await db.$transaction(async (tx) => {
      const created = await tx.project.create({
        data: {
          orgId: viewer.orgId,
          parentId: parsed.parentId ?? null,
          name: parsed.name,
          key,
          color: parsed.color ?? "#5B5BD6",
          description: parsed.description ?? null,
          depth,
          path: "/", // replaced below, once we know the generated id
        },
      });

      // `path` embeds the row's own id, so it can only be written after insert.
      const withPath = await tx.project.update({
        where: { id: created.id },
        data: { path: buildPath(parentPath, created.id) },
      });

      await tx.column.createMany({
        data: DEFAULT_COLUMNS.map((c) => ({ ...c, projectId: created.id })),
      });

      // The creator becomes LEAD so a non-admin who spun up a sub-project can
      // still administer it.
      await tx.projectMember.create({
        data: { projectId: created.id, userId: viewer.id, role: ProjectRole.LEAD },
      });

      await logActivity(
        {
          orgId: viewer.orgId,
          actorId: viewer.id,
          projectId: created.id,
          verb: "project.created",
          meta: { name: parsed.name },
        },
        tx,
      );

      return withPath;
    });

    revalidatePath("/");
    return { id: project.id, key: project.key };
  });
}

const updateSchema = z.object({
  projectId: z.string(),
  name: z.string().trim().min(1).max(80).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  prdUrl: z.string().url().nullable().optional().or(z.literal("")),
});

export async function updateProject(input: z.input<typeof updateSchema>) {
  return guard(async () => {
    const parsed = updateSchema.parse(input);
    await requireProjectManage(parsed.projectId);

    await db.project.update({
      where: { id: parsed.projectId },
      data: {
        ...(parsed.name !== undefined && { name: parsed.name }),
        ...(parsed.color !== undefined && { color: parsed.color }),
        ...(parsed.description !== undefined && { description: parsed.description }),
        ...(parsed.prdUrl !== undefined && { prdUrl: parsed.prdUrl || null }),
      },
    });

    revalidatePath("/");
    revalidatePath(`/p/${parsed.projectId}`);
  });
}

export async function setProjectArchived(projectId: string, archived: boolean) {
  return guard(async () => {
    const { viewer } = await requireProjectManage(projectId);

    // Archiving a parent hides its children from every board, so archive the
    // whole subtree rather than leaving orphans visible.
    const project = await db.project.findUniqueOrThrow({
      where: { id: projectId },
      select: { path: true },
    });

    await db.$transaction(async (tx) => {
      if (archived) {
        await tx.project.update({
          where: { id: projectId },
          data: { archived: true, archivedByAncestor: false },
        });
        await tx.project.updateMany({
          where: {
            orgId: viewer.orgId,
            path: { startsWith: project.path },
            id: { not: projectId },
            archived: false,
          },
          data: { archived: true, archivedByAncestor: true },
        });
      } else {
        await tx.project.update({
          where: { id: projectId },
          data: { archived: false, archivedByAncestor: false },
        });
        await tx.project.updateMany({
          where: {
            orgId: viewer.orgId,
            path: { startsWith: project.path },
            id: { not: projectId },
            archivedByAncestor: true,
          },
          data: { archived: false, archivedByAncestor: false },
        });
      }

      await logActivity(
        {
          orgId: viewer.orgId,
          actorId: viewer.id,
          projectId,
          verb: "project.archived",
          meta: { archived },
        },
        tx,
      );
    });

    revalidatePath("/");
  });
}

export async function deleteProject(projectId: string) {
  return guard(async () => {
    const viewer = await requireOrgAdmin();

    const project = await db.project.findFirst({
      where: { id: projectId, orgId: viewer.orgId },
      select: { path: true, _count: { select: { children: true } } },
    });
    if (!project) throw new AccessError("Project not found");
    if (project._count.children > 0) {
      throw new AccessError("Delete or move the sub-projects first");
    }

    await db.project.delete({ where: { id: projectId } });
    revalidatePath("/");
  });
}

const memberSchema = z.object({
  projectId: z.string(),
  userId: z.string(),
  role: z.nativeEnum(ProjectRole),
});

export async function upsertProjectMember(input: z.input<typeof memberSchema>) {
  return guard(async () => {
    const parsed = memberSchema.parse(input);
    const { viewer } = await requireProjectManage(parsed.projectId);

    // Only add people who already belong to this org.
    const membership = await db.membership.findUnique({
      where: { userId_orgId: { userId: parsed.userId, orgId: viewer.orgId } },
      select: { id: true },
    });
    if (!membership) throw new AccessError("That person is not in this organisation");

    await db.projectMember.upsert({
      where: { userId_projectId: { userId: parsed.userId, projectId: parsed.projectId } },
      create: parsed,
      update: { role: parsed.role },
    });

    await logActivity({
      orgId: viewer.orgId,
      actorId: viewer.id,
      projectId: parsed.projectId,
      verb: "member.added",
      meta: { userId: parsed.userId, role: parsed.role },
    });

    revalidatePath(`/p/${parsed.projectId}`);
  });
}

export async function removeProjectMember(projectId: string, userId: string) {
  return guard(async () => {
    const { viewer } = await requireProjectManage(projectId);

    await db.projectMember.deleteMany({ where: { projectId, userId } });

    await logActivity({
      orgId: viewer.orgId,
      actorId: viewer.id,
      projectId,
      verb: "member.removed",
      meta: { userId },
    });

    revalidatePath(`/p/${projectId}`);
  });
}
