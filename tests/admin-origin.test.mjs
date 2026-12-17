import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {ADMIN_ORIGIN, adminLoginTarget, applicationPath, resolveNavigation} from '../src/admin-origin.js';
import {createRouteNavigation} from '../src/navigation-save.js';
import {safeLoginReturn} from '../src/platforms.js';

const site = 'https://oneshowlearn.com';
const here = new URL(ADMIN_ORIGIN + '/orders');

test('every menu route round trips between app path and independent management URL', () => {
  const menu = readFileSync(new URL('../src/Admin.jsx', import.meta.url), 'utf8');
  const routes = [...menu.matchAll(/\["(\/admin(?:\/[a-z-]+)?)", "(?!\/)/g)].map(match => match[1]);
  assert.ok(new Set(routes).size >= 26);
  for (const path of [...routes, '/admin/login', '/admin/forgot-password']) {
    const short = path.slice('/admin'.length) || '/';
    assert.equal(applicationPath(ADMIN_ORIGIN, short), path);
    assert.equal(applicationPath(ADMIN_ORIGIN, path), path);
    assert.equal(applicationPath(ADMIN_ORIGIN, path + '/'), path);
    assert.deepEqual(resolveNavigation(here, path), {path: short});
    assert.equal(applicationPath(site, short), short);
  }
  assert.deepEqual(resolveNavigation(here, '/admin/orders?tab=1#top'), {path:'/orders?tab=1#top'});
});

test('only exact production origins switch; no credentials or uncontrolled hosts cross over', () => {
  for (const origin of ['http://localhost:4173', ADMIN_ORIGIN + '.example.invalid', 'http://admin.oneshowlearn.com']) {
    assert.equal(applicationPath(origin, '/'), '/');
    assert.deepEqual(resolveNavigation({origin}, '/admin/content'), {path:'/admin/content'});
  }
  for (const path of ['/', '/login', '/app', '/opc']) {
    assert.deepEqual(resolveNavigation(here, path + '?token=fixture#private'), {document:site + path});
  }
  for (const bad of ['//elsewhere.invalid', '/\\elsewhere.invalid', 'https://example.invalid', '/api/admin', '/administrator']) {
    assert.equal(resolveNavigation(here, bad), null);
  }
  assert.deepEqual(resolveNavigation(new URL(site + '/login'), '/admin/orders?private=1#hash'), {document:site + '/admin/orders'});
  assert.deepEqual(resolveNavigation(new URL(site + '/admin/login'), '/admin'), {path:'/admin'});
  assert.deepEqual(resolveNavigation(new URL(site), '/administer'), {path:'/administer'});
});

test('admin sign-in resumes private links, not authentication pages or paths merely starting with admin', () => {
  assert.equal(adminLoginTarget(here), '/admin/orders');
  assert.equal(adminLoginTarget(new URL(ADMIN_ORIGIN)), '/admin');
  for (const path of ['/login', '/forgot-password', '/admin/login/']) {
    assert.equal(adminLoginTarget(new URL(ADMIN_ORIGIN + path)), null);
  }
  for (const path of ['/administer', '/admin%2Forders', '/admin/login', '/admin/forgot-password', '/admin/../app']) {
    assert.equal(safeLoginReturn(path, 'admin', {role:'admin'}), null);
  }
});

test('cross-site navigation waits for draft guards; popstate is handled locally', async () => {
  const target = new EventTarget(), assigned = [], routes = [];
  target.location = {origin:ADMIN_ORIGIN, pathname:'/orders', search:'', hash:'', assign:href=>assigned.push(href)};
  target.history = {state:{}, replaceState(){}, pushState:assert.fail};
  const router = createRouteNavigation(target, path=>routes.push(path), status=>assert.equal(status, ''));
  target.addEventListener('oneshowlearn:before-navigate', event=>event.preventDefault(), {once:true});
  assert.equal(await router.navigate('/app'), false);
  assert.deepEqual(assigned, []);
  assert.equal(await router.navigate('/app'), true);
  assert.deepEqual(assigned, [site + '/app']);
  assert.deepEqual(routes, []);
  target.location.pathname = '/content';
  target.dispatchEvent(new Event('popstate'));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(routes, ['/content']);
  router.dispose();
});
