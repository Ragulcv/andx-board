"use server";

/**
 * Natural-language capture.
 *
 * One rule shapes this whole file: a draft is never filed blind. Every path
 * writes an `IngestMessage` first, hands the parsed draft back to the caller,
 * and only creates a ticket once the person has confirmed it. That is also why
 * a hint the parser could not resolve becomes `null` rather than a best guess —
 * an unset project the user fixes in one click beats a wrong project nobody
 * notices for a week.
 */

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import {
  AccessError,
  isOrgAdmin,
  requireProjectWrite,
  requireViewer,
  type Viewer,
} from "@/lib/access";
import { getVisibleProjects } from "@/lib/queries";
import {
  extractActions,
  hasLlm,
  hasTranscription,
  parseTicketDraft,
  transcribe,
  type ExtractedAction,
  type ParsedTicketDraft,
} from "@/lib/ai";
import { createTicket } from "@/lib/actions/tickets";
import { AI_HOURLY, AUDIO_HOURLY, consumeUsageQuota } from "@/lib/usage-quota";
import {
  IngestSource,
  IngestStatus,
  Priority,
  Severity,
  TicketType,
  type Prisma,
} from "@/generated/prisma";

export type ActionResult<T = void> =
  | ({ ok: true } & (T extends void ? object : { data: T }))
  | { ok: false; error: string };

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

// ---------------------------------------------------------------------------
// Shapes shared with the capture UI
// ---------------------------------------------------------------------------

export type CapturePerson = {
  id: string;
  name: string | null;
  email: string;
  avatarUrl: string | null;
};

export type CaptureProject = {
  id: string;
  name: string;
  key: string;
  /** Everyone who may be assigned work here, project members plus org admins. */
  members: CapturePerson[];
};

export type CaptureDraft = ParsedTicketDraft;

/** What the parser's free-text hints resolved to, so the UI can pre-select. */
export type CaptureSuggestion = {
  projectId: string | null;
  assigneeId: string | null;
};

export type CaptureSubmission = {
  messageId: string;
  draft: CaptureDraft;
  suggestion: CaptureSuggestion;
};

export type MeetingAction = ExtractedAction;

export type MeetingExtraction = {
  messageId: string;
  actions: MeetingAction[];
  /** False when no LLM key is configured, so the UI can explain the empty list. */
  llmConfigured: boolean;
};

export type CaptureHistoryItem = {
  id: string;
  source: IngestSource;
  status: IngestStatus;
  preview: string;
  createdAt: Date;
  ticket: { id: string; key: string } | null;
};

// ---------------------------------------------------------------------------
// Hint resolution
// ---------------------------------------------------------------------------

function norm(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

type Candidate = { id: string; terms: string[] };

/**
 * Resolve a free-text hint ("the payments app", "give it to pranav") to exactly
 * one candidate id.
 *
 * Tiers are tried strongest-first, and a tier that matches more than one
 * candidate resolves to null instead of picking a winner. Ambiguity is a
 * question for the person confirming the draft, not for a tie-break rule.
 */
function resolveHint(hint: string | null | undefined, candidates: Candidate[]): string | null {
  const needle = norm(hint ?? "");
  if (!needle) return null;

  const tiers: ((term: string) => boolean)[] = [
    (term) => term === needle,
    (term) =>
      term.length >= 2 &&
      needle.length >= 2 &&
      (term.startsWith(needle) || needle.startsWith(term)),
    (term) =>
      term.length >= 3 &&
      needle.length >= 3 &&
      (term.includes(needle) || needle.includes(term)),
  ];

  for (const test of tiers) {
    const hits = candidates.filter((c) => c.terms.some((t) => t.length > 0 && test(t)));
    const ids = new Set(hits.map((h) => h.id));
    if (ids.size === 1) return hits[0].id;
    if (ids.size > 1) return null;
  }
  return null;
}

function projectCandidates(projects: { id: string; name: string; key: string }[]): Candidate[] {
  return projects.map((p) => ({ id: p.id, terms: [norm(p.name), norm(p.key)] }));
}

function personCandidates(people: CapturePerson[]): Candidate[] {
  return people.map((p) => {
    const full = norm(p.name ?? "");
    const local = norm(p.email.split("@")[0] ?? "");
    // Match on first name too — people say "ask Pranav", not "ask Pranav Sharma".
    const tokens = full.split(" ").filter((t) => t.length >= 3);
    return { id: p.id, terms: [full, local, ...tokens] };
  });
}

// ---------------------------------------------------------------------------
// Context loading
// ---------------------------------------------------------------------------

/** Org admins can be assigned anywhere, matching `assertAssignable` in tickets.ts. */
async function orgAdmins(viewer: Viewer): Promise<CapturePerson[]> {
  const rows = await db.membership.findMany({
    where: { orgId: viewer.orgId, role: { in: ["OWNER", "ADMIN"] } },
    take: 100,
    select: { user: { select: { id: true, name: true, email: true, avatarUrl: true } } },
  });
  return rows.map((r) => r.user);
}

async function loadCaptureProjects(viewer: Viewer): Promise<CaptureProject[]> {
  const visible = await getVisibleProjects(viewer);
  const writableIds = isOrgAdmin(viewer.orgRole)
    ? null
    : new Set(
        (
          await db.projectMember.findMany({
            where: {
              userId: viewer.id,
              projectId: { in: visible.map((project) => project.id) },
              role: { not: "VIEWER" },
            },
            select: { projectId: true },
          })
        ).map((row) => row.projectId),
      );
  const projects = writableIds
    ? visible.filter((project) => writableIds.has(project.id))
    : visible;
  if (projects.length === 0) return [];

  const [memberRows, admins] = await Promise.all([
    db.projectMember.findMany({
      where: { projectId: { in: projects.map((p) => p.id) } },
      take: 1000,
      select: {
        projectId: true,
        user: { select: { id: true, name: true, email: true, avatarUrl: true } },
      },
    }),
    orgAdmins(viewer),
  ]);

  const byProject = new Map<string, Map<string, CapturePerson>>();
  for (const project of projects) {
    byProject.set(project.id, new Map(admins.map((a) => [a.id, a])));
  }
  for (const row of memberRows) {
    byProject.get(row.projectId)?.set(row.user.id, row.user);
  }

  return projects.map((p) => ({
    id: p.id,
    name: p.name,
    key: p.key,
    members: [...(byProject.get(p.id)?.values() ?? [])].sort((a, b) =>
      (a.name ?? a.email).localeCompare(b.name ?? b.email),
    ),
  }));
}

/** Names the parser uses to ground its guesses. Never ids — the LLM never sees ids. */
function parseContext(projects: CaptureProject[]) {
  const names = new Set<string>();
  for (const project of projects) {
    for (const member of project.members) names.add(member.name ?? member.email);
  }
  return {
    projectNames: projects.map((p) => p.name),
    memberNames: [...names],
  };
}

/** Projects and assignable people the viewer may file into. */
export async function getCaptureOptions() {
  return guard(async () => {
    const viewer = await requireViewer();
    return loadCaptureProjects(viewer);
  });
}

// ---------------------------------------------------------------------------
// Text capture
// ---------------------------------------------------------------------------

const draftShape = z.object({
  title: z.string(),
  description: z.string().nullable(),
  type: z.nativeEnum(TicketType),
  priority: z.nativeEnum(Priority),
  severity: z.nativeEnum(Severity).nullable(),
  projectHint: z.string().nullable(),
  assigneeHint: z.string().nullable(),
  dueDateHint: z.string().nullable(),
  confidence: z.number(),
});

const submitSchema = z.object({
  text: z.string().trim().min(1, "Type or say something first").max(10_000),
  // MOM has its own entry point; a plain capture is web or an inbound message.
  source: z.enum(["WEB", "WHATSAPP"]).default("WEB"),
});

export async function submitCapture(input: z.input<typeof submitSchema>) {
  return guard<CaptureSubmission>(async () => {
    const parsed = submitSchema.parse(input);
    const viewer = await requireViewer();
    if (hasLlm()) {
      await consumeUsageQuota(`ai:${viewer.orgId}:${viewer.id}`, AI_HOURLY);
    }

    // The raw message is recorded before parsing so a crashed or slow LLM call
    // still leaves a trace the user can see in their history.
    const message = await db.ingestMessage.create({
      data: {
        orgId: viewer.orgId,
        authorId: viewer.id,
        source: parsed.source,
        status: IngestStatus.PENDING,
        rawText: parsed.text,
      },
      select: { id: true },
    });

    const projects = await loadCaptureProjects(viewer);

    let draft: CaptureDraft;
    try {
      draft = await parseTicketDraft(parsed.text, parseContext(projects));
    } catch (err) {
      await db.ingestMessage.update({
        where: { id: message.id },
        data: {
          status: IngestStatus.FAILED,
          error: err instanceof Error ? err.message.slice(0, 500) : "Parse failed",
        },
      });
      throw new AccessError("Could not read that. Try rephrasing it.");
    }

    await db.ingestMessage.update({
      where: { id: message.id },
      data: {
        status: IngestStatus.PARSED,
        parsed: draft as unknown as Prisma.InputJsonValue,
        error: null,
      },
    });

    // No revalidate here on purpose: nothing is filed yet, and refreshing the
    // route mid-draft is work the user did not ask for.
    return { messageId: message.id, draft, suggestion: suggestFor(draft, projects) };
  });
}

function suggestFor(draft: CaptureDraft, projects: CaptureProject[]): CaptureSuggestion {
  const projectId = resolveHint(draft.projectHint, projectCandidates(projects));
  const project = projects.find((p) => p.id === projectId);
  return {
    projectId,
    // An assignee only means something inside a project, so it stays unresolved
    // until the project is known.
    assigneeId: project ? resolveHint(draft.assigneeHint, personCandidates(project.members)) : null,
  };
}

// ---------------------------------------------------------------------------
// Voice
// ---------------------------------------------------------------------------

/** Roughly two minutes of Opus. Anything longer is a meeting, not a ticket. */
const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

/**
 * Audio is transcribed and thrown away — only the transcript is ever persisted,
 * and even that happens later via `submitCapture` once the user has edited it.
 */
export async function transcribeAudio(formData: FormData) {
  return guard<{ text: string }>(async () => {
    const viewer = await requireViewer();

    if (!hasTranscription()) {
      throw new AccessError("Voice transcription is not configured");
    }
    await consumeUsageQuota(`audio:${viewer.orgId}:${viewer.id}`, AUDIO_HOURLY);

    const file = formData.get("audio");
    if (!(file instanceof Blob)) throw new AccessError("No audio was received");
    if (file.size === 0) throw new AccessError("That recording was empty");
    if (file.size > MAX_AUDIO_BYTES) {
      throw new AccessError("That recording is too long. Keep voice notes under two minutes.");
    }

    const filename = file instanceof File && file.name ? file.name : "note.webm";
    const text = await transcribe(file, filename);
    if (!text) throw new AccessError("Could not hear that. Try again, or type it instead.");

    return { text };
  });
}

// ---------------------------------------------------------------------------
// Confirmation
// ---------------------------------------------------------------------------

/** Load one of the viewer's own ingest messages. Another author's id is a miss. */
async function ownMessage(messageId: string, viewer: Viewer) {
  const message = await db.ingestMessage.findFirst({
    where: { id: messageId, orgId: viewer.orgId, authorId: viewer.id },
    select: { id: true, status: true, parsed: true, ticketId: true, updatedAt: true },
  });
  if (!message) throw new AccessError("Capture not found");
  return message;
}

/** Atomically reserve a parsed message for one confirmation request. */
async function claimMessage(messageId: string, viewer: Viewer) {
  const claimed = await db.ingestMessage.updateMany({
    where: {
      id: messageId,
      orgId: viewer.orgId,
      authorId: viewer.id,
      status: IngestStatus.PARSED,
    },
    data: { status: IngestStatus.CONFIRMING, error: null },
  });
  if (claimed.count === 1) return;

  const current = await ownMessage(messageId, viewer);
  if (current.status === IngestStatus.CONFIRMED) {
    throw new AccessError("That capture has already been filed");
  }
  if (current.status === IngestStatus.CONFIRMING) {
    throw new AccessError("That capture is already being filed");
  }
  throw new AccessError("Only a parsed capture can be filed");
}

async function releaseMessage(messageId: string, error: string) {
  await db.ingestMessage.updateMany({
    where: { id: messageId, status: IngestStatus.CONFIRMING, ticketId: null },
    data: { status: IngestStatus.PARSED, error: error.slice(0, 500) },
  });
}

const overridesSchema = z.object({
  title: z.string().trim().min(1, "Title is required").max(200).optional(),
  description: z.string().trim().max(10_000).nullable().optional(),
  type: z.nativeEnum(TicketType).optional(),
  priority: z.nativeEnum(Priority).optional(),
  severity: z.nativeEnum(Severity).nullable().optional(),
  projectId: z.string().min(1).optional(),
  assigneeId: z.string().min(1).nullable().optional(),
  dueDate: z.coerce.date().nullable().optional(),
});

const confirmSchema = z.object({
  messageId: z.string().min(1),
  overrides: overridesSchema.optional(),
});

export async function confirmCapture(input: z.input<typeof confirmSchema>) {
  return guard<{ id: string; key: string }>(async () => {
    const parsed = confirmSchema.parse(input);
    const viewer = await requireViewer();
    const message = await ownMessage(parsed.messageId, viewer);

    const draftResult = draftShape.safeParse(message.parsed);
    if (!draftResult.success) throw new AccessError("That draft is no longer readable");
    const draft = draftResult.data;
    const overrides = parsed.overrides ?? {};

    const projects = await loadCaptureProjects(viewer);
    const suggestion = suggestFor(draft, projects);

    const projectId = overrides.projectId ?? suggestion.projectId;
    if (!projectId) throw new AccessError("Choose a project for this ticket");

    // A client-supplied project id proves nothing on its own.
    await requireProjectWrite(projectId, viewer);
    const project = projects.find((p) => p.id === projectId);
    if (!project) throw new AccessError("Project not found");

    const assigneeId =
      overrides.assigneeId !== undefined
        ? overrides.assigneeId
        : projectId === suggestion.projectId
          ? suggestion.assigneeId
          : resolveHint(draft.assigneeHint, personCandidates(project.members));

    const type = overrides.type ?? draft.type;

    await claimMessage(message.id, viewer);

    const created = await createTicket({
      projectId,
      title: overrides.title ?? draft.title,
      description: (overrides.description !== undefined ? overrides.description : draft.description) ?? undefined,
      type,
      priority: overrides.priority ?? draft.priority,
      // Severity only means something on a bug; carrying it elsewhere would
      // skew the build-quality score.
      severity: type === TicketType.BUG ? (overrides.severity ?? draft.severity) : null,
      assigneeId: assigneeId ?? null,
      dueDate: overrides.dueDate ?? null,
    });

    if (!created.ok) {
      await releaseMessage(message.id, created.error);
      throw new AccessError(created.error);
    }

    await db.ingestMessage.update({
      where: { id: message.id },
      data: {
        status: IngestStatus.CONFIRMED,
        ticketId: created.data.id,
        error: null,
      },
    });

    revalidatePath("/capture");
    return created.data;
  });
}

export async function rejectCapture(messageId: string) {
  return guard(async () => {
    const id = z.string().min(1).parse(messageId);
    const viewer = await requireViewer();
    const message = await ownMessage(id, viewer);

    if (message.status === IngestStatus.CONFIRMED || message.status === IngestStatus.CONFIRMING) {
      throw new AccessError("That capture has already been filed");
    }

    await db.ingestMessage.update({
      where: { id: message.id },
      data: { status: IngestStatus.REJECTED },
    });
    revalidatePath("/capture");
  });
}

// ---------------------------------------------------------------------------
// Meeting notes
// ---------------------------------------------------------------------------

const actionShape = z.object({
  title: z.string(),
  description: z.string().nullable(),
  ownerHint: z.string().nullable(),
  projectHint: z.string().nullable(),
  dueDateHint: z.string().nullable(),
});

const notesSchema = z.object({
  notes: z.string().trim().min(1, "Paste the meeting notes first").max(40_000),
  projectId: z.string().min(1).nullable().optional(),
});

export async function submitMeetingNotes(input: z.input<typeof notesSchema>) {
  return guard<MeetingExtraction>(async () => {
    const parsed = notesSchema.parse(input);
    const viewer = await requireViewer();
    if (hasLlm()) {
      await consumeUsageQuota(`ai:${viewer.orgId}:${viewer.id}`, AI_HOURLY);
    }

    // A project scope is optional, but if one is named it has to be writable.
    if (parsed.projectId) await requireProjectWrite(parsed.projectId, viewer);

    const message = await db.ingestMessage.create({
      data: {
        orgId: viewer.orgId,
        authorId: viewer.id,
        source: IngestSource.MOM,
        status: IngestStatus.PENDING,
        rawText: parsed.notes,
      },
      select: { id: true },
    });

    const projects = await loadCaptureProjects(viewer);
    const scoped = parsed.projectId
      ? projects.filter((p) => p.id === parsed.projectId)
      : projects;

    let actions: MeetingAction[];
    try {
      actions = await extractActions(parsed.notes, parseContext(scoped));
    } catch (err) {
      await db.ingestMessage.update({
        where: { id: message.id },
        data: {
          status: IngestStatus.FAILED,
          error: err instanceof Error ? err.message.slice(0, 500) : "Extraction failed",
        },
      });
      throw new AccessError("Could not read those notes. Try a smaller section.");
    }

    await db.ingestMessage.update({
      where: { id: message.id },
      data: {
        status: IngestStatus.PARSED,
        parsed: { actions } as unknown as Prisma.InputJsonValue,
        error: null,
      },
    });

    return { messageId: message.id, actions, llmConfigured: hasLlm() };
  });
}

/**
 * Suggested project and owner per extracted action, so the review checklist
 * arrives pre-filled rather than as forty empty dropdowns.
 */
export async function suggestMeetingAssignments(messageId: string) {
  return guard<{ projectId: string | null; assigneeId: string | null }[]>(async () => {
    const id = z.string().min(1).parse(messageId);
    const viewer = await requireViewer();
    const message = await ownMessage(id, viewer);

    const stored = z
      .object({ actions: z.array(actionShape) })
      .safeParse(message.parsed);
    if (!stored.success) throw new AccessError("Those notes are no longer readable");

    const projects = await loadCaptureProjects(viewer);
    const projectTerms = projectCandidates(projects);

    return stored.data.actions.map((action) => {
      const projectId = resolveHint(action.projectHint, projectTerms);
      const project = projects.find((p) => p.id === projectId);
      return {
        projectId,
        assigneeId: project
          ? resolveHint(action.ownerHint, personCandidates(project.members))
          : null,
      };
    });
  });
}

const confirmActionsSchema = z.object({
  messageId: z.string().min(1),
  actions: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        description: z.string().trim().max(10_000).nullable().optional(),
        projectId: z.string().min(1),
        assigneeId: z.string().min(1).nullable().optional(),
        type: z.nativeEnum(TicketType).default(TicketType.TASK),
        priority: z.nativeEnum(Priority).default(Priority.MEDIUM),
        dueDate: z.coerce.date().nullable().optional(),
      }),
    )
    .min(1, "Check at least one action")
    .max(40),
});

export async function confirmMeetingActions(input: z.input<typeof confirmActionsSchema>) {
  return guard<{ created: { id: string; key: string }[]; failed: string[] }>(async () => {
    const parsed = confirmActionsSchema.parse(input);
    const viewer = await requireViewer();
    const message = await ownMessage(parsed.messageId, viewer);

    // Each row carries its own project, so each row is checked on its own.
    const writable = new Set<string>();
    for (const projectId of new Set(parsed.actions.map((a) => a.projectId))) {
      await requireProjectWrite(projectId, viewer);
      writable.add(projectId);
    }

    await claimMessage(message.id, viewer);

    const created: { id: string; key: string }[] = [];
    const failed: string[] = [];

    for (const action of parsed.actions) {
      if (!writable.has(action.projectId)) {
        failed.push(action.title);
        continue;
      }
      const result = await createTicket({
        projectId: action.projectId,
        title: action.title,
        description: action.description ?? undefined,
        type: action.type,
        priority: action.priority,
        assigneeId: action.assigneeId ?? null,
        dueDate: action.dueDate ?? null,
      });
      if (result.ok) created.push(result.data);
      else failed.push(action.title);
    }

    if (created.length > 0) {
      await db.ingestMessage.update({
        where: { id: message.id },
        data: {
          status: IngestStatus.CONFIRMED,
          // The row holds one ticket link; the first is the entry point into the batch.
          ticketId: created[0].id,
        },
      });
    } else {
      await releaseMessage(message.id, "No meeting actions could be filed");
    }

    revalidatePath("/capture");
    return { created, failed };
  });
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

export async function getCaptureHistory(limit = 10) {
  return guard<CaptureHistoryItem[]>(async () => {
    const take = z.number().int().min(1).max(50).parse(limit);
    const viewer = await requireViewer();

    const rows = await db.ingestMessage.findMany({
      where: { orgId: viewer.orgId, authorId: viewer.id },
      orderBy: { createdAt: "desc" },
      take,
      select: {
        id: true,
        source: true,
        status: true,
        rawText: true,
        transcript: true,
        createdAt: true,
        ticket: { select: { id: true, key: true } },
      },
    });

    return rows.map((row) => ({
      id: row.id,
      source: row.source,
      status: row.status,
      preview: (row.rawText ?? row.transcript ?? "").slice(0, 160),
      createdAt: row.createdAt,
      ticket: row.ticket,
    }));
  });
}
