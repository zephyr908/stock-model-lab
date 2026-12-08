'use strict';
/* 模型实验室服务器版：静态站 + 主板数据按需取接口。
   无第三方依赖，只用 Node 自带 http/fs；只监听 127.0.0.1，由 nginx 的 /lab/ 反代进来。
   3194 只的全量行情留在服务器磁盘，网页只按日期取当天那一小份，不下载整份大文件。 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.LAB_PORT || 8791);
const HOST = '127.0.0.1';
const ROOT = path.resolve(process.env.LAB_ROOT || path.resolve(__dirname, '..')); // 仓库根：静态资产都在这里
const DATA = path.join(__dirname, 'data');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8'
};
const ALLOW_EXT = new Set(Object.keys(MIME));
const NAME_RE = /^[A-Za-z0-9._-]+$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function send(res, code, body, type, cache) {
  res.writeHead(code, {
    'Content-Type': type || 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': cache || 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(body);
}
function json(res, code, obj) {
  send(res, code, JSON.stringify(obj), 'application/json; charset=utf-8', 'no-store');
}
function readJson(fp) {
  try { return JSON.parse(fs.readFileSync(fp, 'utf8')); } catch { return null; }
}
function safeData(name) {
  if (!NAME_RE.test(name)) return null;
  const fp = path.join(DATA, name);
  return fp.startsWith(DATA + path.sep) ? fp : null;
}

function api(req, res, u) {
  const p = u.pathname;
  if (p === '/api/health') {
    let days = 0;
    try { days = fs.readdirSync(path.join(DATA, 'day')).filter(x => /\.json$/.test(x)).length; } catch {}
    return json(res, 200, { ok: true, at: new Date().toISOString(), root: ROOT,
                            day_slices: days, port: PORT });
  }
  let fp = null;
  if (p === '/api/mainboard/scope') fp = safeData('scope.json');
  else if (p === '/api/mainboard/rate') fp = safeData('rate.json');
  else if (p === '/api/mainboard/days') {
    let out = [];
    try {
      out = fs.readdirSync(path.join(DATA, 'day')).filter(x => /^\d{4}-\d{2}-\d{2}\.json$/.test(x))
        .map(x => x.slice(0, 10)).sort();
    } catch {}
    return json(res, 200, { dates: out });
  } else if (p === '/api/mainboard/day' || p === '/api/mainboard/recommend') {
    const d = u.searchParams.get('date') || '';
    if (!DAY_RE.test(d)) return json(res, 400, { error: 'date 必须是 YYYY-MM-DD' });
    fp = safeData(path.join(p === '/api/mainboard/day' ? 'day' : 'recommend', d + '.json'));
  } else {
    return json(res, 404, { error: 'unknown api' });
  }
  const doc = fp ? readJson(fp) : null;
  if (!doc) return json(res, 200, { ready: false, date: u.searchParams.get('date') || null });
  return json(res, 200, doc);
}

function staticFile(req, res, u) {
  let name = decodeURIComponent(u.pathname);
  if (name === '/' || name === '') name = '/index.html';
  if (name.startsWith('/api/')) return json(res, 404, { error: 'unknown api' });
  if (!NAME_RE.test(name.slice(1))) return send(res, 403, 'forbidden', 'text/plain; charset=utf-8');
  const fp = path.join(ROOT, name.slice(1));
  if (!fp.startsWith(ROOT + path.sep)) return send(res, 403, 'forbidden', 'text/plain; charset=utf-8');
  const ext = path.extname(fp).toLowerCase();
  if (!ALLOW_EXT.has(ext)) return send(res, 404, 'not found', 'text/plain; charset=utf-8');
  let buf;
  try { buf = fs.readFileSync(fp); } catch { return send(res, 404, 'not found', 'text/plain; charset=utf-8'); }
  res.writeHead(200, { 'Content-Type': MIME[ext], 'Content-Length': buf.length,
                       'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' });
  res.end(buf);
}

http.createServer((req, res) => {
  let u;
  try { u = new URL(req.url, 'http://' + HOST); } catch { return send(res, 400, 'bad url', 'text/plain; charset=utf-8'); }
  if (u.pathname.startsWith('/api/')) {
    try { return api(req, res, u); }
    catch (e) { return json(res, 500, { error: String(e && e.message || e).slice(0, 200) }); }
  }
  return staticFile(req, res, u);
}).listen(PORT, HOST, () => console.log('LAB_SERVER_OK http://' + HOST + ':' + PORT + ' root=' + ROOT));
