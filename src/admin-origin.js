// The application keeps its existing /admin route names. Only the dedicated
// HTTPS site's address bar uses /, /login, /orders, ... .
export const ADMIN_ORIGIN = 'https://admin.oneshowlearn.com';
const SITE_ORIGIN = 'https://oneshowlearn.com';
const adminPath = /^\/admin(?:\/[a-z0-9-]+)?\/?$/;

export function applicationPath(origin, pathname) {
  if (origin !== ADMIN_ORIGIN) return pathname;
  const path = pathname.replace(/\/$/, '');
  if (adminPath.test(path)) return path;
  return '/admin' + path;
}

// Reuse the private readiness document so a refresh needs no additional public
// proxy route. Only this known view (never arbitrary query data) is resumed.
export const monitorRoute = '/admin/readiness?view=monitor';
export function currentRoute(location) {
  const path = applicationPath(location.origin, location.pathname);
  return path === '/admin/readiness' && new URLSearchParams(location.search).get('view') === 'monitor'
    ? monitorRoute : path;
}

export function adminLoginTarget(location) {
  const path = currentRoute(location);
  if (path === monitorRoute) return path;
  return adminPath.test(path) && !/^\/admin\/(login|forgot-password)\/?$/.test(path) ? path : null;
}

// Decide after navigation guards have accepted the transition. Public buttons
// request the existing URL as a document: the optional apex redirect can be
// enabled or rolled back at the proxy without shipping another client.
export function resolveNavigation({origin, pathname: current}, value) {
  if (origin !== ADMIN_ORIGIN && origin !== SITE_ORIGIN) return {path: value};
  if (typeof value !== 'string' || !/^\/(?!\/)/.test(value) || /[\\\x00-\x1f]/.test(value)) return null;
  const url = new URL(value, origin);
  if (url.origin !== origin) return null;
  const {pathname, search, hash} = url;
  if (adminPath.test(pathname)) {
    if (origin === SITE_ORIGIN) {
      // The fallback legacy shell may still be active. Keep its own links
      // client-side until the proxy switch, without reloading on every click.
      return adminPath.test(current) ? {path: value} : {document: SITE_ORIGIN + pathname};
    }
    const shortPath = pathname.slice('/admin'.length).replace(/\/$/, '') || '/';
    return {path: shortPath + search + hash};
  }
  if (origin === ADMIN_ORIGIN) {
    // No query, fragment or credentials cross the site boundary.
    if (!['/', '/app', '/login', '/opc'].includes(pathname)) return null;
    return {document: SITE_ORIGIN + pathname};
  }
  return {path: value};
}
