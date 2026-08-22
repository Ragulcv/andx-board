/**
 * LLM and speech-to-text clients.
 *
 * Both degrade gracefully: with no API key the app still works, it just falls
 * back to a dumber path (heuristic parsing, text-only capture). That keeps local
 * development and the first deploy unblocked on credentials.
 */
import { Priority, Severity, TicketType } from "@/generated/prisma";

const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
const GROQ_TRANSCRIBE_URL = "https://api.groq.com/openai/v1/audio/transcriptions";

export function hasLlm() {
  return Boolean(process.env.OPENROUTER_API_KEY);
}

export function hasTranscription() {
  return Boolean(process.env.GROQ_API_KEY);
}

type ChatOptions = {
  system: string;
  user: string;
  maxTokens?: number;
  /** Ask the model for strict JSON. Callers still validate the result. */
  json?: boolean;
};

export async function chat(opts: ChatOptions): Promise<string | null> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return null;

  try {
    const res = await fetch(OPENROUTER_URL, {
      method: "POST",
      signal: AbortSignal.timeout(30_000),
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.OPENROUTER_MODEL || "anthropic/claude-3.5-haiku",
        max_tokens: opts.maxTokens ?? 800,
        temperature: 0.1,
        ...(opts.json && { response_format: { type: "json_object" } }),
        messages: [
          { role: "system", content: opts.system },
          { role: "user", content: opts.user },
        ],
      }),
    });

    if (!res.ok) {
      console.error("openrouter request failed", res.status);
      return null;
    }
    const body = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    return body.choices?.[0]?.message?.content ?? null;
  } catch (err) {
    console.error("openrouter request failed", err instanceof Error ? err.name : "unknown");
    return null;
  }
}

/** Transcribe an audio blob with Groq Whisper. Returns null when unconfigured. */
export async function transcribe(
  audio: Blob,
  filename = "note.webm",
): Promise<string | null> {
  const key = process.env.GROQ_API_KEY;
  if (!key) return null;

  const form = new FormData();
  form.append("file", audio, filename);
  form.append("model", "whisper-large-v3-turbo");
  form.append("response_format", "text");

  try {
    const res = await fetch(GROQ_TRANSCRIBE_URL, {
      method: "POST",
      signal: AbortSignal.timeout(60_000),
      headers: { Authorization: `Bearer ${key}` },
      body: form,
    });
    if (!res.ok) {
      console.error("groq transcription failed", res.status);
      return null;
    }
    return (await res.text()).trim();
  } catch (err) {
    console.error("groq transcription failed", err instanceof Error ? err.name : "unknown");
    return null;
  }
}

// ---------------------------------------------------------------------------
// Ticket extraction
// ---------------------------------------------------------------------------

export type ParsedTicketDraft = {
  title: string;
  description: string | null;
  type: TicketType;
  priority: Priority;
  severity: Severity | null;
  /** Free-text name the speaker used; resolved to a real project by the caller. */
  projectHint: string | null;
  assigneeHint: string | null;
  dueDateHint: string | null;
  confidence: number;
};

const EXTRACT_SYSTEM = `You convert a developer's informal note into one structured ticket.

Return ONLY a JSON object with these keys:
- title: string, imperative and under 90 characters. Strip filler like "we need to" or "can someone".
- description: string or null. Include any detail that did not fit the title: steps to reproduce, context, links. Null if the note was a single short sentence.
- type: "TASK" | "BUG" | "CHORE". BUG when something is broken, failing, erroring or regressing. CHORE for upgrades, cleanup, config and dependency work. TASK otherwise.
- priority: "URGENT" | "HIGH" | "MEDIUM" | "LOW". Default MEDIUM unless urgency is stated or clearly implied.
- severity: "BLOCKER" | "CRITICAL" | "MAJOR" | "MINOR" | "TRIVIAL", or null when type is not BUG. Severity is how badly it breaks, NOT how soon to fix it.
- projectHint: the project or product name mentioned, verbatim, or null.
- assigneeHint: the person's name mentioned as owner, or null. Ignore the speaker referring to themselves.
- dueDateHint: any deadline phrase verbatim ("by Friday", "before the September launch"), or null.
- confidence: 0 to 1, how confident you are this is a well-formed single ticket. Below 0.5 when the note is vague, or appears to describe several unrelated items.

Never invent detail that is not in the note.`;

/** Deterministic fallback so capture still works with no LLM key configured. */
function heuristicParse(text: string): ParsedTicketDraft {
  const clean = text.trim().replace(/\s+/g, " ");
  const lower = clean.toLowerCase();

  const bugWords = ["bug", "broken", "fails", "failing", "error", "crash", "not working", "regression"];
  const choreWords = ["upgrade", "bump", "cleanup", "clean up", "refactor", "migrate", "config"];

  const type = bugWords.some((w) => lower.includes(w))
    ? TicketType.BUG
    : choreWords.some((w) => lower.includes(w))
      ? TicketType.CHORE
      : TicketType.TASK;

  const urgent = ["urgent", "asap", "critical", "blocker", "immediately", "right now"];
  const priority = urgent.some((w) => lower.includes(w)) ? Priority.URGENT : Priority.MEDIUM;

  const firstSentence = clean.split(/(?<=[.!?])\s/)[0] ?? clean;
  const title = firstSentence.length > 90 ? `${firstSentence.slice(0, 87)}...` : firstSentence;

  return {
    title,
    description: clean.length > title.length ? clean : null,
    type,
    priority,
    severity: type === TicketType.BUG ? Severity.MAJOR : null,
    projectHint: null,
    assigneeHint: null,
    dueDateHint: null,
    // Flagged low so the UI nudges the user to check it before filing.
    confidence: 0.3,
  };
}

function coerceEnum<T extends Record<string, string>>(
  value: unknown,
  enumObj: T,
  fallback: T[keyof T],
): T[keyof T] {
  const v = typeof value === "string" ? value.toUpperCase() : "";
  return (Object.values(enumObj) as string[]).includes(v)
    ? (v as T[keyof T])
    : fallback;
}

/**
 * Turn a raw note (typed or transcribed) into a ticket draft. Always returns a
 * draft — the caller shows it for confirmation rather than filing it blind.
 */
export async function parseTicketDraft(
  text: string,
  context?: { projectNames?: string[]; memberNames?: string[] },
): Promise<ParsedTicketDraft> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("Nothing to parse");
  if (!hasLlm()) return heuristicParse(trimmed);

  const hints = [
    context?.projectNames?.length
      ? `Known projects: ${context.projectNames.join(", ")}.`
      : "",
    context?.memberNames?.length
      ? `Known people: ${context.memberNames.join(", ")}.`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  const raw = await chat({
    system: EXTRACT_SYSTEM,
    user: hints ? `${hints}\n\nNote:\n${trimmed}` : `Note:\n${trimmed}`,
    json: true,
    maxTokens: 700,
  });

  if (!raw) return heuristicParse(trimmed);

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const title = typeof parsed.title === "string" ? parsed.title.trim() : "";
    if (!title) return heuristicParse(trimmed);

    const type = coerceEnum(parsed.type, TicketType, TicketType.TASK);

    return {
      title: title.slice(0, 200),
      description:
        typeof parsed.description === "string" && parsed.description.trim()
          ? parsed.description.trim()
          : null,
      type,
      priority: coerceEnum(parsed.priority, Priority, Priority.MEDIUM),
      severity:
        type === TicketType.BUG
          ? coerceEnum(parsed.severity, Severity, Severity.MAJOR)
          : null,
      projectHint: typeof parsed.projectHint === "string" ? parsed.projectHint : null,
      assigneeHint: typeof parsed.assigneeHint === "string" ? parsed.assigneeHint : null,
      dueDateHint: typeof parsed.dueDateHint === "string" ? parsed.dueDateHint : null,
      confidence:
        typeof parsed.confidence === "number"
          ? Math.min(1, Math.max(0, parsed.confidence))
          : 0.6,
    };
  } catch {
    return heuristicParse(trimmed);
  }
}

// ---------------------------------------------------------------------------
// Meeting notes -> action items
// ---------------------------------------------------------------------------

export type ExtractedAction = {
  title: string;
  description: string | null;
  ownerHint: string | null;
  projectHint: string | null;
  dueDateHint: string | null;
};

const MOM_SYSTEM = `You extract action items from meeting notes.

Return ONLY a JSON object: { "actions": [ ... ] }. Each action has:
- title: imperative, under 90 characters
- description: supporting context from the notes, or null
- ownerHint: the person named as responsible, or null
- projectHint: the project or product it concerns, or null
- dueDateHint: any deadline phrase verbatim, or null

Extract only genuine commitments and decisions that require follow-up work.
Ignore discussion, status updates and background. If there are none, return an empty array.`;

export async function extractActions(
  notes: string,
  context?: { projectNames?: string[]; memberNames?: string[] },
): Promise<ExtractedAction[]> {
  if (!hasLlm() || !notes.trim()) return [];

  const hints = [
    context?.projectNames?.length ? `Known projects: ${context.projectNames.join(", ")}.` : "",
    context?.memberNames?.length ? `Known people: ${context.memberNames.join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const raw = await chat({
    system: MOM_SYSTEM,
    user: hints ? `${hints}\n\nNotes:\n${notes}` : `Notes:\n${notes}`,
    json: true,
    maxTokens: 2000,
  });
  if (!raw) return [];

  try {
    const parsed = JSON.parse(raw) as { actions?: unknown };
    if (!Array.isArray(parsed.actions)) return [];

    return parsed.actions
      .map((a) => a as Record<string, unknown>)
      .filter((a) => typeof a.title === "string" && a.title.trim())
      .slice(0, 40)
      .map((a) => ({
        title: (a.title as string).trim().slice(0, 200),
        description:
          typeof a.description === "string" && a.description.trim()
            ? a.description.trim()
            : null,
        ownerHint: typeof a.ownerHint === "string" ? a.ownerHint : null,
        projectHint: typeof a.projectHint === "string" ? a.projectHint : null,
        dueDateHint: typeof a.dueDateHint === "string" ? a.dueDateHint : null,
      }));
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// CLAUDE.md context analysis
// ---------------------------------------------------------------------------

export type ContextAnalysis = {
  summary: string;
  changeSummary: string | null;
  driftFlags: string[];
  risks: string[];
  healthScore: number;
};

const CONTEXT_SYSTEM = `You review a project's CLAUDE.md context file, which developers submit every few days.

You are given the current file, optionally the previous version, and a list of the project's open ticket titles.

Return ONLY JSON:
- summary: 2-3 sentences on what this file says the project is and how it is built.
- changeSummary: what materially changed since the previous version, or null if there was no previous version. Ignore whitespace and rewording; report substance only.
- driftFlags: array of short strings. A drift flag is where the documented context disagrees with what the tickets say is actually being built, or where the file describes something as settled that the tickets show is still in dispute. Empty array if none.
- risks: array of short strings naming genuine engineering risks the file reveals or fails to address. Empty array if none.
- healthScore: 0-100. High when the file is specific, current, and matches the ticket reality. Low when it is stale, vague, generic, or contradicts the work in flight.

Be blunt and specific. Do not pad. Never invent detail.`;

export async function analyzeContextSubmission(input: {
  content: string;
  previous?: string | null;
  openTicketTitles?: string[];
}): Promise<ContextAnalysis | null> {
  if (!hasLlm()) return null;

  const parts = [`CURRENT CLAUDE.md:\n${input.content.slice(0, 24_000)}`];
  if (input.previous) {
    parts.push(`PREVIOUS VERSION:\n${input.previous.slice(0, 24_000)}`);
  }
  if (input.openTicketTitles?.length) {
    parts.push(`OPEN TICKETS:\n- ${input.openTicketTitles.slice(0, 60).join("\n- ")}`);
  }

  const raw = await chat({
    system: CONTEXT_SYSTEM,
    user: parts.join("\n\n---\n\n"),
    json: true,
    maxTokens: 1200,
  });
  if (!raw) return null;

  try {
    const p = JSON.parse(raw) as Record<string, unknown>;
    const strings = (v: unknown) =>
      Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 12) : [];

    return {
      summary: typeof p.summary === "string" ? p.summary : "",
      changeSummary: typeof p.changeSummary === "string" ? p.changeSummary : null,
      driftFlags: strings(p.driftFlags),
      risks: strings(p.risks),
      healthScore:
        typeof p.healthScore === "number"
          ? Math.min(100, Math.max(0, Math.round(p.healthScore)))
          : 50,
    };
  } catch {
    return null;
  }
}
