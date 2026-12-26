import type { UpdateCheckResult } from '../src/shared/types.js';

export const RELEASES_PAGE = 'https://github.com/Turiumquq/Retic/releases';
const LATEST_RELEASE_PAGE = `${RELEASES_PAGE}/latest`;
const LATEST_RELEASE_API = 'https://api.github.com/repos/Turiumquq/Retic/releases/latest';
const REQUEST_TIMEOUT_MS = 8_000;

/** The newest release, or null when the project has none. */
type LatestRelease = { version: string; url: string } | null;
type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** -1, 0 or 1 comparing dotted versions such as "1.0.0" and "v1.2". */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.replace(/^v/i, '').split(/[.-]/).map((p) => Number.parseInt(p, 10) || 0);
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

/** The latest-release page redirects to `/releases/tag/<tag>`, or to `/releases` without a release. */
async function fromPage(fetchFn: Fetch): Promise<LatestRelease> {
  const res = await fetchFn(LATEST_RELEASE_PAGE, {
    method: 'HEAD',
    redirect: 'manual',
    headers: { 'User-Agent': 'Retic' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (res.status === 404) return null;
  const location = res.headers.get('location');
  if (res.status < 300 || res.status >= 400 || !location) throw new Error(`release page: HTTP ${res.status}`);
  const url = new URL(location, LATEST_RELEASE_PAGE);
  const tag = /\/releases\/tag\/([^/]+)$/.exec(url.pathname)?.[1];
  if (tag) return { version: decodeURIComponent(tag).replace(/^v/i, ''), url: url.href };
  if (url.href === RELEASES_PAGE) return null;
  throw new Error('release page: unexpected redirect');
}

async function fromApi(fetchFn: Fetch, api: string): Promise<LatestRelease> {
  const res = await fetchFn(api, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Retic' },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`release API: HTTP ${res.status}`);
  const body = (await res.json()) as { tag_name?: string; html_url?: string };
  const version = (body.tag_name ?? '').replace(/^v/i, '');
  return version ? { version, url: body.html_url || RELEASES_PAGE } : null;
}

/**
 * Asks the release page first: the API allows 60 anonymous requests an hour per IP, which
 * the users of a shared proxy exit use up between them, and then answers 403. A dropped
 * connection gets another try. `apiOverride` checks only that feed.
 */
export async function checkForUpdate(
  current: string,
  apiOverride?: string,
  fetchFn: Fetch = fetch,
): Promise<UpdateCheckResult> {
  const page = () => fromPage(fetchFn);
  const attempts = apiOverride
    ? [() => fromApi(fetchFn, apiOverride)]
    : [page, () => fromApi(fetchFn, LATEST_RELEASE_API), page];
  for (const attempt of attempts) {
    try {
      const release = await attempt();
      if (!release) return { status: 'none', current };
      return compareVersions(release.version, current) > 0
        ? { status: 'available', current, latest: release.version, url: release.url }
        : { status: 'latest', current, latest: release.version };
    } catch (err) {
      console.warn('[update]', err instanceof Error ? err.message : err);
    }
  }
  return { status: 'error', current };
}
