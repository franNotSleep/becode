/**
 * Resolve what someone typed into the preview's address bar against the app it shows.
 *
 * The preview only ever shows the running app: a path, a query, a hash — never another origin.
 * Resolving with `URL` and comparing origins catches every spelling a prefix check misses
 * (`//evil.com`, `/\evil.com`, `javascript:`). The window and `show_page` both call this, so the
 * two cannot disagree about what is in bounds.
 */
export function previewUrl(base: string, input: string): string | null {
  try {
    const url = new URL(input.trim() || "/", base);
    return url.origin === new URL(base).origin ? url.href : null;
  } catch {
    return null;
  }
}
