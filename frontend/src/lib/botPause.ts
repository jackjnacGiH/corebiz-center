/** Shared staff-reply bot pause and auto-resume timing helpers for OmniChat UI. */

export const STAFF_REPLY_AUTO_RESUME_MS = 10 * 60 * 1000;

export interface BotPauseFields {
  bot_enabled?: boolean | null;
  bot_pause_reason?: string | null;
  bot_auto_resume_at?: string | null;
}

/**
 * Returns true if the bot is enabled or its temporary auto-resume deadline
 * has already elapsed at `nowMs` (matching server-side auto-resume semantics).
 */
export function isBotEffectivelyEnabled(conv: BotPauseFields, nowMs = Date.now()): boolean {
  if (conv.bot_enabled !== false) return true;
  if (!conv.bot_auto_resume_at) return false;
  const resumeAt = Date.parse(conv.bot_auto_resume_at);
  return Number.isFinite(resumeAt) && resumeAt <= nowMs;
}

/**
 * Computes the earliest delay in milliseconds until any paused conversation's
 * scheduled `bot_auto_resume_at` deadline elapses, or null if none are pending.
 */
export function nextAutoResumeDelayMs(
  convs: Array<BotPauseFields | null | undefined>,
  nowMs = Date.now(),
): number | null {
  let earliest = Number.POSITIVE_INFINITY;
  for (const conv of convs) {
    if (!conv || conv.bot_enabled !== false || !conv.bot_auto_resume_at) continue;
    const resumeAt = Date.parse(conv.bot_auto_resume_at);
    if (Number.isFinite(resumeAt) && resumeAt > nowMs && resumeAt < earliest) {
      earliest = resumeAt;
    }
  }
  if (!Number.isFinite(earliest)) return null;
  return Math.max(250, Math.min(earliest - nowMs + 250, 2_147_000_000));
}

/**
 * Formats a compact Thai pause reason + scheduled resume time label when
 * the bot is effectively paused, or null if the bot is currently active.
 */
export function formatBotPauseStatus(
  conv: BotPauseFields,
  nowMs = Date.now(),
  manualLabel = 'ปิดเอง',
): string | null {
  if (isBotEffectivelyEnabled(conv, nowMs)) return null;
  const reasonLabel =
    conv.bot_pause_reason === 'staff_reply'
      ? 'แอดมินตอบ'
      : conv.bot_pause_reason === 'escalation'
        ? 'ส่งต่อทีมงาน'
        : conv.bot_pause_reason === 'manual'
          ? manualLabel
          : null;
  const resumeAt = conv.bot_auto_resume_at ? Date.parse(conv.bot_auto_resume_at) : NaN;
  const resumeLabel = Number.isFinite(resumeAt) && resumeAt > nowMs
    ? `เปิดอัตโนมัติ ${new Date(resumeAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}`
    : null;
  const parts = [reasonLabel, resumeLabel].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}
