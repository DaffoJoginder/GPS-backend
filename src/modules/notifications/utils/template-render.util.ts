/** NOT-02 — {{variable}} interpolation. Unknown placeholders are left as-is (visible bug, not silent data loss). */
export function renderTemplate(body: string, variables: Record<string, string | number>): string {
  return body.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) => {
    const value = variables[key];
    return value === undefined ? match : String(value);
  });
}
