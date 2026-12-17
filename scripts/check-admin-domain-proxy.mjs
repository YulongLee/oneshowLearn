// Standalone routing gate: no published ports, application, credentials or external network.
// Disposable local TLS certificates only; no production certificate is loaded.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const image = 'nginx:1.27-alpine';
const main = 'oneshowlearn.com', admin = 'admin.oneshowlearn.com';
const deploy = file => fileURLToPath(new URL('../deploy/' + file, import.meta.url));
const snippet = 'include /etc/nginx/snippets/oneshowlearn-app.conf;';
const site = readFileSync(deploy('nginx-oneshowlearn-https.conf'), 'utf8');
assert.equal(site.split(snippet).length, 2, 'one apex snippet insertion point');
const vhosts = site.replace(snippet, 'include /review/admin-entry.conf;\n    ' + snippet)
  + '\n' + readFileSync(deploy('optional/admin-site.conf'), 'utf8');
const config = `events {}
http {
  server {
    listen 127.0.0.1:8791;
    return 200 "$request_method $uri $args|$http_authorization|$http_cookie";
  }
  ${vhosts}
}
`;

function docker(args) {
  const result = spawnSync('docker', args, {encoding:'utf8', timeout:20000});
  assert.equal(result.status, 0, String(result.error || result.stderr || result.stdout));
  return result.stdout;
}

docker(['image', 'inspect', image]);
const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'osl-admin-vhost-')));
const bind = (source, target) => ['--mount', `type=bind,source=${source},target=${target},readonly`];
let container, checks = 0;
try {
  const tls = [];
  for (const domain of [admin, main]) {
    const key = path.join(dir, domain+'.key'), cert = path.join(dir, domain+'.crt');
    const result = spawnSync('openssl', ['req','-x509','-newkey','rsa:2048','-nodes','-days','1',
      '-subj','/CN='+domain,'-addext','subjectAltName=DNS:'+domain,'-keyout',key,'-out',cert],
      {encoding:'utf8',timeout:15000});
    assert.equal(result.status, 0, String(result.error || result.stderr));
    const prefix = '/etc/letsencrypt/live/'+domain+'/';
    tls.push(...bind(key, prefix+'privkey.pem'), ...bind(cert, prefix+'fullchain.pem'));
  }
  writeFileSync(path.join(dir, 'nginx.conf'), config);
  container = docker(['run', '--detach', '--rm', '--pull=never', '--network', 'none', '--read-only',
    '--tmpfs', '/var/run', '--tmpfs', '/var/log/nginx', '--tmpfs', '/var/cache/nginx',
    ...tls,
    ...bind(path.join(dir, 'nginx.conf'), '/review/nginx.conf'),
    ...bind(deploy('optional/admin-entry.conf'), '/review/admin-entry.conf'),
    ...bind(deploy('nginx-oneshowlearn-app.conf'), '/etc/nginx/snippets/oneshowlearn-app.conf'),
    '--entrypoint', 'nginx', image, '-c', '/review/nginx.conf', '-g', 'daemon off;']).trim();
  docker(['exec', container, 'nginx', '-t', '-c', '/review/nginx.conf']);

  // Verify SNI and certificate selection; never follow a redirect or use DNS.
  function request(host, uri, status, method = 'GET', port = 443) {
    const raw = docker(['exec', container, 'curl', '-sS', '--max-time', '5', '--noproxy', '*',
      '--resolve', host+':'+port+':127.0.0.1', '--cacert', '/etc/letsencrypt/live/'+host+'/fullchain.pem',
      '-H', 'Authorization: fixture', '-H', 'Cookie: fixture=1', '-i',
      ...(method === 'HEAD' ? ['--head'] : ['-X',method]), (port === 443 ? 'https://' : 'http://')+host+uri]);
    const [head, body] = raw.split('\r\n\r\n');
    assert.equal(Number(head.split(' ')[1]), status, `${method} ${host}${uri}: ${head}`);
    checks++;
    return {head, body, location:head.match(/^Location: (.+)$/mi)?.[1]};
  }

  assert.equal(request(admin, '/login', 308, 'GET', 80).location, 'https://' + admin + '/login');
  const menu = readFileSync(new URL('../src/Admin.jsx', import.meta.url), 'utf8');
  const pages = [...menu.matchAll(/\["\/admin(\/[a-z-]+)", "(?!\/)/g)].map(match=>match[1]);
  assert.equal(pages.length, 25);
  for (const route of ['/', ...pages, '/orders/', '/login', '/forgot-password', '/assets/', '/admin/orders']) {
    const upstream = route === '/' ? '/admin' : route === '/admin/orders' ? route : '/admin' + route.replace(/\/$/, '');
    assert.equal(request(admin, route, 200).body, 'GET ' + upstream + ' ||');
  }
  assert.equal(request(admin, '/orders', 200, 'HEAD').body, '');
  request(admin, '/orders', 405, 'POST');
  request(admin, '/assets/missing.js', 404);
  assert.equal(request(admin, '/api/admin/orders?offset=20', 200).body, 'GET /api/admin/orders offset=20|fixture|fixture=1');
  assert.equal(request(admin, '/api/auth/login', 200, 'POST').body, 'POST /api/auth/login |fixture|fixture=1');
  assert.match(request(admin, '/robots.txt', 200).body, /^User-agent: \*\nDisallow: \/\n$/);
  for (const route of ['/sitemap.xml', '/llms.txt', '/course-offer']) request(admin, route, 404);
  const query = '?token=not-a-token&next=https://example.invalid/';
  assert.equal(request(admin, '/guides/article-7' + query, 302).location, 'https://' + main + '/guides/article-7');
  for (const route of ['/admin', '/admin/orders', '/admin/login']) {
    const redirect = request(main, route + query, 302);
    assert.equal(redirect.location, 'https://' + admin + (route.slice(6) || '/'));
    assert.match(redirect.head, /^Referrer-Policy: no-referrer$/mi);
    assert.match(redirect.head, /^Cache-Control: no-store$/mi);
  }
  request(main, '/admin/orders', 405, 'POST');
  assert.equal(request(main, '/', 200).body, 'GET / ||');
  assert.equal(request(main, '/api/admin/orders', 200).body, 'GET /api/admin/orders |fixture|fixture=1');
} finally {
  try {
    if (container) docker(['rm', '--force', container]);
  } finally {
    rmSync(dir, {recursive:true, force:true});
  }
}
console.log(`PASS ${checks} isolated admin vhost checks (local TLS, no public DNS).`);
