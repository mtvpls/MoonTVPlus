/* Shared TV-only navigation. Never leave /tv on a remote Back press. */
type TVRouter = { replace: (href: string) => void };
const HOME = '/tv';
const ROUTES = /^\/tv(?:\/(?:search|movie|series|anime|variety|private(?:\/quark)?|me|detail|play|category\/[a-zA-Z0-9_-]+))?$/;
const LAST_ROUTE = '4utv_webos_last_route_v1';
let trail: string[] = [];
let lastBack = 0;

export function isTVBackKey(event: Pick<KeyboardEvent, 'key' | 'keyCode' | 'which'>) {
  return ['Escape', 'Back', 'GoBack', 'BrowserBack'].includes(event.key) ||
    event.keyCode === 461 || event.which === 461 ||
    event.keyCode === 10009 || event.which === 10009;
}

export function tvRoute(href: string): string | null {
  try {
    const url = new URL(href, window.location.origin);
    if (url.origin !== window.location.origin || !ROUTES.test(url.pathname)) return null;
    // Do not save auth parameters, remote endpoints, or app bootstrap flags.
    const params = new URLSearchParams();
    for (const key of ['source', 'id', 'title', 'year', 'stype', 'q', 'line', 'index', 'fileName', 'tag', 'type', 'page', 'folder', 'sort']) {
      const value = url.searchParams.get(key);
      if (value !== null) params.set(key, value);
    }
    const query = params.toString();
    return url.pathname + (query ? '?' + query : '');
  } catch { return null; }
}

export function rememberTVRoute(href: string) {
  const route = tvRoute(href);
  if (!route) return;
  const previous = trail[trail.length - 1];
  if (previous !== route) {
    if (route === HOME) trail = [HOME];
    else if (previous?.split('?')[0] === route.split('?')[0] && (!route.startsWith('/tv/private/') || (new URL(previous,window.location.origin).searchParams.get('id')||'0')===(new URL(route,window.location.origin).searchParams.get('id')||'0'))) trail[trail.length - 1] = route;
    else if (trail[trail.length - 2] === route) trail.pop();
    else trail.push(route);
    if (trail.length > 30) trail = trail.slice(-30);
  }
  try {
    // Resume using existing playback records (episode + time), not a stale
    // explicit index from the initial URL.
    const saved = new URL(route, window.location.origin);
    if (saved.pathname === '/tv/play') saved.searchParams.delete('index');
    localStorage.setItem(LAST_ROUTE, saved.pathname + saved.search);
  } catch { /* local storage unavailable */ }
}

export function restoreTVRoute(): string {
  try { return tvRoute(localStorage.getItem(LAST_ROUTE) || HOME) || HOME; }
  catch { return HOME; }
}

export function navigateTVBack(router: TVRouter) {
  const now = Date.now();
  if (now - lastBack < 250) return;
  lastBack = now;
  const current = tvRoute(window.location.href);
  if (current === HOME) return; // Stay in app at root, Home key exits via TV OS.
  if (trail[trail.length - 1] === current) trail.pop();
  let target = trail[trail.length - 1];
  if (!target || target === current) {
    const url = new URL(window.location.href);
    if (url.pathname === '/tv/play') {
      url.pathname = '/tv/detail';
      url.searchParams.delete('index');
      target = tvRoute(url.href) || HOME;
    } else target = HOME;
  }
  router.replace(target);
}
