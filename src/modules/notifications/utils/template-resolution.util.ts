export interface TemplateLike {
  eventCode: string;
  channel: string;
  language: string;
  isSystem: boolean;
}

/**
 * NOT-02 — tenant templates override system templates for the same
 * (eventCode, channel, language). Language falls back to `en` when the
 * user's preferred language has no template at all.
 */
export function resolveTemplate<T extends TemplateLike>(
  templates: T[],
  eventCode: string,
  channel: string,
  language: string,
  fallbackLanguage = 'en',
): T | undefined {
  const forLanguage = (lang: string) =>
    templates.filter((t) => t.eventCode === eventCode && t.channel === channel && t.language === lang);

  const candidates = forLanguage(language).length > 0 ? forLanguage(language) : forLanguage(fallbackLanguage);
  const tenantTemplate = candidates.find((t) => !t.isSystem);
  return tenantTemplate ?? candidates.find((t) => t.isSystem);
}
