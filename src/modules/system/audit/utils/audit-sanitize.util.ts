const SECRET = /password|token|secret|authorization/i;

export function sanitizeAuditPayload(value: unknown): Record<string, unknown> | null {
  if (value == null) return null;
  if (typeof value !== 'object') return { value };
  const raw = JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
  stripSecrets(raw);
  const json = JSON.stringify(raw);
  if (json.length > 8000) return { truncated: true, preview: json.slice(0, 8000) };
  return raw;
}

function stripSecrets(value: Record<string, unknown>) {
  for (const [key, nested] of Object.entries(value)) {
    if (SECRET.test(key)) {
      value[key] = '[redacted]';
      continue;
    }
    if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
      stripSecrets(nested as Record<string, unknown>);
    }
  }
}
