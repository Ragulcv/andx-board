import { Resend } from "resend";

/**
 * Email is a side effect of a server action, never the point of one. Every
 * function here resolves to a result object instead of throwing, so a failed
 * send can be logged without rolling back the invite or reset that produced it.
 */
export type MailResult = { ok: true } | { ok: false; error: string };

const API_KEY = process.env.RESEND_API_KEY ?? "";
const FROM = process.env.EMAIL_FROM ?? "AndX Board <onboarding@resend.dev>";

// Constructed lazily: instantiating Resend with an empty key throws, and dev
// runs with no key at all.
let client: Resend | null = null;
function getClient(): Resend {
  if (!client) client = new Resend(API_KEY);
  return client;
}

type Message = {
  to: string;
  subject: string;
  html: string;
};

async function send({ to, subject, html }: Message): Promise<MailResult> {
  if (!API_KEY) {
    if (process.env.NODE_ENV !== "production") {
      // Email bodies contain password-reset and invite bearer links. Log only
      // harmless metadata so terminal capture and hosted dev logs cannot be
      // used to take over an account.
      console.info(`[mail] RESEND_API_KEY is unset — body omitted. to: ${to}; subject: ${subject}`);
      return { ok: true };
    }
    return { ok: false, error: "Email delivery is not configured" };
  }

  try {
    const { error } = await getClient().emails.send({
      from: FROM,
      to,
      subject,
      html,
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to send email",
    };
  }
}

/** Escape anything interpolated into a template — names and titles are user input. */
function esc(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * One chrome for all three emails: light background, no images, one button.
 * Inline styles only — every client that matters strips <style> blocks.
 */
function layout(bodyHtml: string, previewText: string): string {
  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f4f4f7;">
    <span style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(previewText)}</span>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f7;padding:40px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#ffffff;border:1px solid #e2e2e8;border-radius:12px;">
            <tr>
              <td style="padding:28px 32px 0 32px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
                <div style="font-size:14px;font-weight:600;letter-spacing:-0.01em;color:#17171c;">AndX Board</div>
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px 32px 32px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#17171c;">
                ${bodyHtml}
              </td>
            </tr>
          </table>
          <div style="max-width:440px;margin:16px auto 0 auto;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;line-height:1.5;color:#8b8b98;text-align:center;">
            Sent by AndX Board. If you were not expecting this, you can ignore it.
          </div>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

function button(href: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0;">
    <tr>
      <td style="background:#5b5bd6;border-radius:8px;">
        <a href="${esc(href)}" style="display:inline-block;padding:11px 20px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;">${esc(label)}</a>
      </td>
    </tr>
  </table>`;
}

function fallbackLink(href: string): string {
  return `<p style="margin:0;font-size:12px;line-height:1.5;color:#8b8b98;">Or paste this into your browser:<br /><span style="color:#5c5c68;word-break:break-all;">${esc(href)}</span></p>`;
}

export async function sendInviteEmail(params: {
  to: string;
  inviterName: string;
  orgName: string;
  acceptUrl: string;
}): Promise<MailResult> {
  const { to, inviterName, orgName, acceptUrl } = params;
  const body = `
    <h1 style="margin:0 0 12px 0;font-size:20px;line-height:1.3;font-weight:600;color:#17171c;">You have been invited to ${esc(orgName)}</h1>
    <p style="margin:0 0 4px 0;color:#5c5c68;">${esc(inviterName)} added you to the ${esc(orgName)} board on AndX Board. Set a password and you are in.</p>
    ${button(acceptUrl, "Accept invitation")}
    <p style="margin:0 0 16px 0;font-size:13px;color:#5c5c68;">This link expires in 7 days.</p>
    ${fallbackLink(acceptUrl)}
  `;
  return send({
    to,
    subject: `${inviterName} invited you to ${orgName} on AndX Board`,
    html: layout(body, `Join ${orgName} on AndX Board`),
  });
}

export async function sendPasswordResetEmail(params: {
  to: string;
  resetUrl: string;
}): Promise<MailResult> {
  const { to, resetUrl } = params;
  const body = `
    <h1 style="margin:0 0 12px 0;font-size:20px;line-height:1.3;font-weight:600;color:#17171c;">Reset your password</h1>
    <p style="margin:0 0 4px 0;color:#5c5c68;">Use the button below to choose a new password for your AndX Board account.</p>
    ${button(resetUrl, "Set a new password")}
    <p style="margin:0 0 16px 0;font-size:13px;color:#5c5c68;">This link expires in 1 hour. If you did not request it, nothing has changed.</p>
    ${fallbackLink(resetUrl)}
  `;
  return send({
    to,
    subject: "Reset your AndX Board password",
    html: layout(body, "Reset your AndX Board password"),
  });
}

export async function sendTicketAssignedEmail(params: {
  to: string;
  ticketKey: string;
  ticketTitle: string;
  projectName: string;
  url: string;
  assignerName: string;
}): Promise<MailResult> {
  const { to, ticketKey, ticketTitle, projectName, url, assignerName } = params;
  const body = `
    <h1 style="margin:0 0 12px 0;font-size:20px;line-height:1.3;font-weight:600;color:#17171c;">${esc(assignerName)} assigned you a ticket</h1>
    <p style="margin:0 0 4px 0;color:#5c5c68;">${esc(projectName)}</p>
    <p style="margin:0;color:#17171c;"><span style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;color:#5c5c68;">${esc(ticketKey)}</span> &nbsp;${esc(ticketTitle)}</p>
    ${button(url, "Open ticket")}
    ${fallbackLink(url)}
  `;
  return send({
    to,
    subject: `${ticketKey} assigned to you: ${ticketTitle}`,
    html: layout(body, `${ticketKey} — ${ticketTitle}`),
  });
}
