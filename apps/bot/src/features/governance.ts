import { duration, esc, fmtDate, type Proposal } from "@qorewatch/core";
import type { View } from "../telegram/views.js";

const STATUS: Record<string, string> = {
  PROPOSAL_STATUS_VOTING_PERIOD: "🗳 voting",
  PROPOSAL_STATUS_DEPOSIT_PERIOD: "💰 waiting for deposit",
  PROPOSAL_STATUS_PASSED: "✅ passed",
  PROPOSAL_STATUS_REJECTED: "❌ rejected",
  PROPOSAL_STATUS_FAILED: "⚠️ failed",
};

export const proposalTitle = (p: Proposal) => esc(p.title || p.messages.map((m) => m.split(".").pop()!.replace(/^Msg/, "")).join(", ") || `Proposal ${p.id}`);

/**
 * Trim a proposal summary to a readable length at a sentence or word boundary, never mid-word.
 * Returns plain (unescaped) text; the caller escapes it. A trailing "…" marks where it was cut.
 */
export function clampSummary(text: string, max = 240): string {
  const s = text.replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const window = s.slice(0, max);
  const sentence = Math.max(window.lastIndexOf(". "), window.lastIndexOf("! "), window.lastIndexOf("? "));
  if (sentence >= Math.floor(max * 0.6)) return window.slice(0, sentence + 1);
  const space = window.lastIndexOf(" ");
  return (space > 0 ? window.slice(0, space) : window).replace(/[\s,;:.!?–—-]+$/, "") + "…";
}

/** A moment in the chat's own time zone, with UTC in brackets, e.g. "Thu 19 Nov, 21:00 GMT+1 (20:00 UTC)". */
export function localTime(iso: string, tz: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return esc(iso);
  const local = (zone: string, withName: boolean) =>
    new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      ...(withName ? { timeZoneName: "short" } : {}),
    }).format(d);
  if (tz === "UTC" || tz === "Etc/UTC") return `${local("UTC", false)} UTC`;
  const utcHm = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return `${local(tz, true)} (${utcHm} UTC)`;
}

/** Friendly time remaining until `iso`, e.g. "1 h 12 min". Clamped at zero. */
export function endsIn(iso: string, now: number): string {
  return duration(Math.max(0, Math.round((Date.parse(iso) - now) / 1000)), 1);
}

export function proposalsView(recent: Proposal[]): View {
  const voting = recent.filter((p) => p.status === "PROPOSAL_STATUS_VOTING_PERIOD");
  const lines = [voting.length ? `🗳 <b>${voting.length} proposal${voting.length === 1 ? "" : "s"} open for voting</b>` : "🗳 <b>No proposals are open for voting.</b>", ""];
  for (const p of recent.slice(0, 6)) {
    lines.push(`<b>#${esc(p.id)}</b> ${proposalTitle(p)}`, `${STATUS[p.status] ?? esc(p.status)}${p.status === "PROPOSAL_STATUS_VOTING_PERIOD" && p.votingEndTime ? `, ends ${fmtDate(p.votingEndTime)}` : ""}`, "");
  }
  lines.push("New proposals and voting deadlines are announced here unless you mute governance in /settings.");
  return { html: lines.join("\n").trim() };
}

export { STATUS as PROPOSAL_STATUS };
