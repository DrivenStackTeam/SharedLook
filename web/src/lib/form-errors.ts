// One message per field from a zod failure, keyed by the issue's path, so
// "tasks.2" points at the third task line. zod's own flattenError collapses
// array items into their parent key, which loses the per-line errors.

interface IssueLike {
  path: PropertyKey[];
  message: string;
}

export function fieldErrorsOf(error: {
  issues: IssueLike[];
}): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    if (!(key in fields)) fields[key] = issue.message;
  }
  return fields;
}
