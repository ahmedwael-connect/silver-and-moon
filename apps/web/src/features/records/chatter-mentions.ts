import type { MentionableUserDto } from "@erp/shared";

export interface ActiveMentionQuery {
  query: string;
  startIndex: number;
  endIndex: number;
}

/**
 * Detects an active `@query` token immediately preceding `cursorPos`.
 * Returns null if cursor is not inside a mention token.
 */
export function detectActiveMention(text: string, cursorPos: number): ActiveMentionQuery | null {
  const safePos = Math.max(0, Math.min(cursorPos, text.length));
  const before = text.slice(0, safePos);
  const match = /(?:^|\s)@([^\s@]{0,40})$/.exec(before);
  if (!match) {
    return null;
  }
  const query = match[1] ?? "";
  const atIndex = before.lastIndexOf("@");
  if (atIndex < 0) {
    return null;
  }
  return {
    query,
    startIndex: atIndex,
    endIndex: safePos,
  };
}

/**
 * Filters mentionable users by case-insensitive displayName or email match.
 */
export function filterMentionableUsers(
  users: readonly MentionableUserDto[],
  query: string,
  limit = 6,
): MentionableUserDto[] {
  const q = query.trim().toLowerCase();
  if (!q) {
    return users.slice(0, limit);
  }
  return users
    .filter((u) => u.displayName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q))
    .slice(0, limit);
}

/**
 * Replaces the active `@query` range with `@<displayName> ` and returns the updated text + next cursor.
 */
export function insertMentionIntoText(
  text: string,
  active: ActiveMentionQuery,
  user: MentionableUserDto,
): { nextText: string; nextCursorPos: number } {
  const prefix = text.slice(0, active.startIndex);
  const suffix = text.slice(active.endIndex);
  const inserted = `@${user.displayName} `;
  const nextText = `${prefix}${inserted}${suffix}`;
  return {
    nextText,
    nextCursorPos: prefix.length + inserted.length,
  };
}
