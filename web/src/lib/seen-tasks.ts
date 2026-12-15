// Which tasks a crew member had already seen on a project, kept in the
// browser so the Projects list can badge newly assigned work. Storing the id
// set (not a timestamp) means an old task reassigned today still counts as
// new, and no assigned_at column is needed. Browser storage is a convenience
// here, not protection: what a crew member can see at all is decided by the
// database rules.

function storageKey(userId: string, projectId: string): string {
  return `sharedlook:seen-tasks:${userId}:${projectId}`;
}

export function getSeenTaskIds(userId: string, projectId: string): string[] {
  try {
    const raw = localStorage.getItem(storageKey(userId, projectId));
    if (raw === null) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === "string");
  } catch {
    // Private browsing or a corrupted entry: treat as nothing seen.
    return [];
  }
}

export function markTasksSeen(
  userId: string,
  projectId: string,
  taskIds: string[],
): void {
  try {
    localStorage.setItem(storageKey(userId, projectId), JSON.stringify(taskIds));
  } catch {
    // Storage full or unavailable: the badge just stays until it works.
  }
}

// How many of the visible tasks are new since the last visit. Never opened
// the project before? Everything assigned counts as new.
export function countUnseenTasks(
  userId: string,
  projectId: string,
  visibleTaskIds: string[],
): number {
  const seen = new Set(getSeenTaskIds(userId, projectId));
  return visibleTaskIds.filter((id) => !seen.has(id)).length;
}
