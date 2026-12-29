import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);
const apiDir = path.dirname(fileURLToPath(import.meta.url));
const siteRoot = path.resolve(apiDir, '..');
try {
  const localEnv = await fs.readFile(path.join(siteRoot, '.env'), 'utf8');
  for (const line of localEnv.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
  }
} catch {}
const port = Number(process.env.PORT || 3001);
const supabaseUrl = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
let adminSetupKey = process.env.ADMIN_SETUP_KEY || '';
if (!adminSetupKey) {
  adminSetupKey = crypto.randomBytes(32).toString('hex');
  await fs.appendFile(path.join(siteRoot, '.env'), `${process.env.PORT ? '' : 'PORT=3001\n'}ADMIN_SETUP_KEY=${adminSetupKey}\n`, 'utf8');
}
const cpfHashSecret = process.env.CPF_HASH_SECRET || adminSetupKey;
function randomAccountId() { return String(crypto.randomInt(0, 100000000)).padStart(8, '0'); }
function validDisplayName(value) { return /^[A-Za-z0-9._-]{1,60}$/.test(value); }
const rate = new Map();
const memoryMode = !supabaseUrl || !serviceKey;
const memory = { users: [], sessions: [], ledger: [], support: [], settings: { id: 'main', banner_image: '', banner_images: '[]', banner_title: 'Grandes jogos. Em destaque.', ticker_text: '', mission_title: '', mission_text: '', footer_png1: '', footer_png2: '', footer_png3: '', xip_key: '' } };

function send(res, status, data, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    ...headers
  });
  res.end(JSON.stringify(data));
}
function publicUser(row) {
  return { id: row.id, username: row.username === '__master_admin__' ? 'Administrador' : row.username, displayName: row.display_name || '', accountId: row.account_id || '', birthDate: row.birth_date || '', cpfMasked: row.cpf_display || '', phone: row.phone || '', role: row.role, credits: Number(row.credits || 0), demoBetLimit: Number(row.demo_bet_limit || 0), limitsUpdatedAt: row.limits_updated_at || null, isBanned: Boolean(row.is_banned), bannedUntil: row.banned_until || null, banReason: row.ban_reason || '', created_at: row.created_at };
}
function randomDisplayName() {
  const names = ['Viajante', 'Explorador', 'Jogador', 'Estrela', 'Cometa', 'Campeão'];
  return names[crypto.randomInt(names.length)] + crypto.randomInt(1000, 10000);
}
function tokenHash(token) { return crypto.createHash('sha256').update(token).digest('hex'); }
function safeEqual(a, b) {
  const aa = Buffer.from(String(a)); const bb = Buffer.from(String(b));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}
function limited(req, key, max = 12, windowMs = 10 * 60 * 1000) {
  const now = Date.now(); const ip = req.socket.remoteAddress || 'unknown'; const k = ip + ':' + key;
  let item = rate.get(k);
  if (!item || now > item.until) item = { count: 0, until: now + windowMs };
  item.count++; rate.set(k, item);
  return item.count <= max;
}
async function body(req, limit = 20000) {
  let raw = ''; for await (const chunk of req) { raw += chunk; if (raw.length > limit) throw Object.assign(new Error('too_large'), { status: 413 }); }
  try { return raw ? JSON.parse(raw) : {}; } catch { throw Object.assign(new Error('invalid_json'), { status: 400 }); }
}
async function rawBody(req, limit = 20000) {
  const chunks = []; let size = 0;
  for await (const chunk of req) { size += chunk.length; if (size > limit) throw Object.assign(new Error('too_large'), { status: 413 }); chunks.push(chunk); }
  return Buffer.concat(chunks);
}
async function db(table, { method = 'GET', query = '', data, prefer } = {}) {
  if (memoryMode) {
    const params = new URLSearchParams(query);
    if (table === 'family_users') {
      if (method === 'POST') {
        if (memory.users.some(row => row.username === data.username || (data.cpf_hash && row.cpf_hash === data.cpf_hash))) { const err = new Error('duplicate'); err.details = { code: '23505' }; throw err; }
        const row = { id: crypto.randomUUID(), username: data.username, display_name: data.display_name || '', account_id: data.account_id || '', birth_date: data.birth_date, cpf_hash: data.cpf_hash || '', cpf_display: data.cpf_display || '', phone: data.phone || '', password_salt: data.password_salt, password_hash: data.password_hash, role: 'member', credits: 0, demo_bet_limit: 0, limits_updated_at: null, is_banned: false, banned_until: null, ban_reason: '', created_at: new Date().toISOString() };
        memory.users.push(row); return [row];
      }
      let rows = memory.users.filter(row => !params.has('id') || row.id === params.get('id').slice(3));
      rows = rows.filter(row => !params.has('username') || row.username === params.get('username').slice(3));
      rows = rows.filter(row => !params.has('account_id') || row.account_id === params.get('account_id').slice(3));
      rows = rows.filter(row => !params.has('cpf_hash') || row.cpf_hash === params.get('cpf_hash').slice(3));
      rows = rows.filter(row => !params.has('role') || row.role === params.get('role').slice(3));
      if (method === 'PATCH') { rows.forEach(row => Object.assign(row, data)); return rows; }
      return rows;
    }
    if (table === 'demo_settings') {
      if (method === 'PATCH' || method === 'POST') Object.assign(memory.settings, data || {});
      return [memory.settings];
    }
    if (table === 'support_messages') {
      if (method === 'POST') { const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...data }; memory.support.push(row); return [row]; }
      return memory.support.slice(-100).reverse();
    }    if (table === 'family_sessions') {
      if (method === 'POST') { memory.sessions.push({ ...data }); return []; }
      if (method === 'DELETE') { const token = params.get('token_hash')?.slice(3); memory.sessions = memory.sessions.filter(row => row.token_hash !== token); return []; }
      return memory.sessions.filter(row => !params.has('token_hash') || row.token_hash === params.get('token_hash').slice(3));
    }
    if (table === 'credit_ledger') {
      return memory.ledger.filter(row => row.user_id === params.get('user_id')?.slice(3)).sort((a,b) => b.created_at.localeCompare(a.created_at)).slice(0, 30);
    }
    return [];
  }
  const headers = { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey };
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;
  const response = await fetch(supabaseUrl + '/rest/v1/' + table + (query ? '?' + query : ''), {
    method, headers, body: data === undefined ? undefined : JSON.stringify(data)
  });
  const text = await response.text();
  let parsed = null; try { parsed = text ? JSON.parse(text) : null; } catch {}
  if (!response.ok) {
    const err = new Error('database_error'); err.status = response.status; err.details = parsed; throw err;
  }
  return parsed;
}
async function rpc(name, args) {
  if (memoryMode && name === 'admin_add_demo_credits') {
    const user = memory.users.find(row => row.id === args.p_user_id);
    if (!user) throw new Error('user_not_found');
    user.credits = Number(user.credits || 0) + Number(args.p_amount);
    memory.ledger.push({ user_id: user.id, amount: Number(args.p_amount), note: String(args.p_note || ''), created_at: new Date().toISOString() });
    return user.credits;
  }
  const response = await fetch(supabaseUrl + '/rest/v1/rpc/' + name, {
    method: 'POST', headers: { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, 'Content-Type': 'application/json' }, body: JSON.stringify(args)
  });
  const text = await response.text(); let parsed = null; try { parsed = text ? JSON.parse(text) : null; } catch {}
  if (!response.ok) { const err = new Error('rpc_error'); err.status = response.status; err.details = parsed; throw err; }
  return parsed;
}
async function readDemoSettings() {
  if (memoryMode) return { ...memory.settings };
  const rows = await db('demo_settings', { query: 'id=eq.main&select=*', method: 'GET' });
  return rows?.[0] || { id: 'main' };
}
function isBanActive(row) { return Boolean(row?.is_banned && (!row.banned_until || Date.parse(row.banned_until) > Date.now())); }
async function userByEmail(email) {
  const q = new URLSearchParams({ select: 'id,username,display_name,account_id,birth_date,cpf_display,phone,password_salt,password_hash,role,credits,demo_bet_limit,limits_updated_at,is_banned,banned_until,ban_reason,created_at', username: 'eq.' + email, limit: '1' });
  return (await db('family_users', { query: q.toString() }))?.[0] || null;
}
async function userByCpfHash(hash) {
  const q = new URLSearchParams({ select: 'id,username,display_name,account_id,birth_date,cpf_display,phone,password_salt,password_hash,role,credits,demo_bet_limit,limits_updated_at,is_banned,banned_until,ban_reason,created_at', cpf_hash: 'eq.' + hash, limit: '1' });
  return (await db('family_users', { query: q.toString() }))?.[0] || null;
}

async function sessionUser(req) {
  const h = req.headers.authorization || ''; const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!token || token.length > 120) return null;
  const q = new URLSearchParams({ select: 'user_id,expires_at', token_hash: 'eq.' + tokenHash(token), limit: '1' });
  const session = (await db('family_sessions', { query: q.toString() }))?.[0];
  if (!session || Date.parse(session.expires_at) <= Date.now()) return null;
  const q2 = new URLSearchParams({ select: 'id,username,display_name,account_id,birth_date,cpf_hash,cpf_display,phone,role,credits,demo_bet_limit,limits_updated_at,is_banned,banned_until,ban_reason,created_at', id: 'eq.' + session.user_id, limit: '1' });
  const row = (await db('family_users', { query: q2.toString() }))?.[0];
  return row && !isBanActive(row) ? { row, tokenHash: tokenHash(token) } : null;
}
async function createSession(user) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
  await db('family_sessions', { method: 'POST', data: { token_hash: tokenHash(token), user_id: user.id, expires_at: expires }, prefer: 'return=minimal' });
  return token;
}
async function serveStatic(req, res, pathname) {
  const decodedPath = decodeURIComponent(pathname);
  let normalizedPath = decodedPath; while (normalizedPath.length > 1 && normalizedPath.endsWith('/')) normalizedPath = normalizedPath.slice(0, -1);
  const appRoutes = new Set(['/', '/slots', '/cassinoaovivo', '/esportes', '/promocoes', '/codigos-promocionais', '/conta', '/nootle']);
  let requested = appRoutes.has(normalizedPath) ? '/index.html' : decodedPath;
  if (requested !== '/index.html' && !requested.startsWith('/assets/')) return send(res, 404, { error: 'not_found' });
  const target = path.resolve(siteRoot, '.' + requested);
  if (!target.startsWith(siteRoot + path.sep) && target !== path.join(siteRoot, 'index.html')) return send(res, 403, { error: 'forbidden' });
  if (requested.startsWith('/assets/') && !target.startsWith(path.join(siteRoot, 'assets') + path.sep)) return send(res, 403, { error: 'forbidden' });
  let bytes; try { bytes = await fs.readFile(target); } catch { return send(res, 404, { error: 'not_found' }); }
  const ext = path.extname(target).toLowerCase();
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
  res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream', 'Cache-Control': ext === '.html' ? 'no-store' : 'public, max-age=3600', 'Access-Control-Allow-Origin': '*' });
  res.end(bytes);
}
function cpfHash(value) { return crypto.createHmac('sha256', cpfHashSecret).update(String(value || '').replace(/\D/g, '')).digest('hex'); }
function isValidCpf(value) {
  const cpf = String(value || '').replace(/\D/g, '');
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1{10}$/.test(cpf)) return false;
  const calc = (length, factor) => {
    let sum = 0;
    for (let i = 0; i < length; i++) sum += Number(cpf[i]) * (factor - i);
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  return calc(9, 10) === Number(cpf[9]) && calc(10, 11) === Number(cpf[10]);
}
async function handle(req, res) {
  if (req.method === 'OPTIONS') return send(res, 204, {});
  const u = new URL(req.url, 'http://local'); const p = u.pathname;
  if (p === '/api/health' && req.method === 'GET') return send(res, 200, { ok: true, mode: memoryMode ? 'family-demo-memory' : 'family-demo' });
  if (p === '/api/public-settings' && req.method === 'GET') {
    const settings = await readDemoSettings();
    let carouselImages = []; try { carouselImages = JSON.parse(settings.banner_images || '[]'); } catch {}
    return send(res, 200, { bannerImage: settings.banner_image || '/assets/home-banner.jpg', carouselImages: Array.isArray(carouselImages) ? carouselImages : [], bannerTitle: settings.banner_title || 'Grandes jogos. Em destaque.', tickerText: settings.ticker_text || '', footerPng1: settings.footer_png1 || '', footerPng2: settings.footer_png2 || '', footerPng3: settings.footer_png3 || '', missionTitle: settings.mission_title || '', missionText: settings.mission_text || '' });
  }

  if (p === '/api/signup' && req.method === 'POST') {
    if (!limited(req, 'signup', 8)) return send(res, 429, { error: 'Tente novamente em alguns minutos.' });
    const data = await body(req); const email = String(data.email || '').trim().toLowerCase(); const password = String(data.password || ''); const confirmPassword = String(data.confirmPassword || ''); const birthDate = String(data.birthDate || ''); const cpf = String(data.cpf || '').replace(/\D/g, ''); const phone = String(data.phone || '').replace(/\D/g, '').slice(0, 13);
    if (cpf && !isValidCpf(cpf)) return send(res, 400, { error: 'Informe um CPF válido ou deixe o campo em branco.' });
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return send(res, 400, { error: 'Informe um e-mail válido.' });
    if (phone && !/^\d{10,13}$/.test(phone)) return send(res, 400, { error: 'Confira o telefone ou deixe o campo em branco.' });
    if (password !== confirmPassword) return send(res, 400, { error: 'As senhas não coincidem.' });
    if (password.length < 10 || password.length > 128 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) return send(res, 400, { error: 'Use 10 ou mais caracteres, com maiúscula, minúscula, número e símbolo.' });
    const birth = new Date(birthDate + 'T00:00:00.000Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(birthDate) || Number.isNaN(birth.getTime()) || birth.toISOString().slice(0, 10) !== birthDate || birth > new Date()) return send(res, 400, { error: 'Informe uma data de nascimento válida.' });
    const today = new Date(); let age = today.getUTCFullYear() - birth.getUTCFullYear();
    if (today.getUTCMonth() < birth.getUTCMonth() || (today.getUTCMonth() === birth.getUTCMonth() && today.getUTCDate() < birth.getUTCDate())) age--;
    if (age < 18) return send(res, 403, { error: 'O cadastro é permitido apenas para maiores de 18 anos.' });
    const salt = crypto.randomBytes(16).toString('hex'); const hash = await scrypt(password, salt, 64);
    try {
      const rows = await db('family_users', { method: 'POST', data: { username: email, display_name: randomDisplayName(), account_id: randomAccountId(), birth_date: birthDate, cpf_hash: cpf ? cpfHash(cpf) : null, cpf_display: cpf ? '***.***.***-' + cpf.slice(-2) : '', phone, password_salt: salt, password_hash: Buffer.from(hash).toString('hex') }, prefer: 'return=representation' });
      const user = rows[0]; const token = await createSession(user);
      return send(res, 201, { token, user: publicUser(user) });
    } catch (e) {
      if (e.details?.code === '23505') return send(res, 409, { error: 'Esse e-mail ou CPF já está cadastrado.' });
      throw e;
    }
  }
  if (p === '/api/admin/login' && req.method === 'POST') {
    if (!limited(req, 'admin-login', 8)) return send(res, 429, { error: 'Tente novamente em alguns minutos.' });
    if (!adminSetupKey) return send(res, 503, { error: 'A chave administrativa não está configurada no servidor.' });
    const data = await body(req); const key = String(data.key || '');
    if (!safeEqual(key, adminSetupKey)) return send(res, 401, { error: 'Chave administrativa inválida.' });
    if (!memoryMode) return send(res, 503, { error: 'O login administrativo separado está disponível no modo demonstrativo local.' });
    let admin = memory.users.find(row => row.username === '__master_admin__');
    if (!admin) {
      const salt = crypto.randomBytes(16).toString('hex');
      const fakeHash = crypto.randomBytes(64).toString('hex');
      admin = { id: crypto.randomUUID(), username: '__master_admin__', password_salt: salt, password_hash: fakeHash, role: 'admin', credits: 0, created_at: new Date().toISOString() };
      memory.users.push(admin);
    }
    const token = await createSession(admin);
    return send(res, 200, { token, user: publicUser(admin) });
  }  if (p === '/api/login' && req.method === 'POST') {
    if (!limited(req, 'login', 12)) return send(res, 429, { error: 'Tente novamente em alguns minutos.' });
    const data = await body(req); const identifier = String(data.identifier || data.email || '').trim(); const password = String(data.password || '');
    if (identifier.length > 254 || password.length > 128) return send(res, 400, { error: 'E-mail/CPF ou senha inválidos.' });
    const user = identifier.includes('@') ? await userByEmail(identifier.toLowerCase()) : (isValidCpf(identifier) ? await userByCpfHash(cpfHash(identifier)) : null);
    if (!user) return send(res, 401, { error: 'E-mail/CPF ou senha inválidos.' });
    const test = await scrypt(password, user.password_salt, 64); const saved = Buffer.from(user.password_hash, 'hex');
    if (saved.length !== test.length || !crypto.timingSafeEqual(saved, test)) return send(res, 401, { error: 'E-mail ou senha inválidos.' });
    if (isBanActive(user)) return send(res, 403, { error: user.banned_until ? 'Conta temporariamente suspensa.' : 'Conta permanentemente suspensa.' });
    const token = await createSession(user); return send(res, 200, { token, user: publicUser(user) });
  }
  if (p === '/api/logout' && req.method === 'POST') {
    const auth = await sessionUser(req); if (auth) await db('family_sessions', { method: 'DELETE', query: 'token_hash=eq.' + auth.tokenHash });
    return send(res, 200, { ok: true });
  }
  if (p === '/api/me' && req.method === 'GET') {
    const auth = await sessionUser(req); if (!auth) return send(res, 401, { error: 'Entre na sua conta.' });
    return send(res, 200, { user: publicUser(auth.row) });
  }
  if (p.startsWith('/api/')) {
    const auth = await sessionUser(req); if (!auth) return send(res, 401, { error: 'Entre na sua conta.' });
    if (p === '/api/account' && req.method === 'PUT') {
      if (auth.row.role !== 'member') return send(res, 403, { error: 'Configuração disponível para contas da família.' });
      const data = await body(req); const displayName = String(data.displayName || '').trim().slice(0, 60); if (displayName && !validDisplayName(displayName)) return send(res, 400, { error: 'Use letras sem acentos, números, ponto, hífen ou sublinhado, sem espaços.' }); const hasPhone = Object.hasOwn(data, 'phone'); const phone = hasPhone ? String(data.phone || '').replace(/\D/g, '').slice(0, 13) : String(auth.row.phone || '');
      if (hasPhone && phone && !/^\d{10,13}$/.test(phone)) return send(res, 400, { error: 'Confira o telefone ou deixe o campo em branco.' });
      const hasLimits = Object.hasOwn(data, 'demoBetLimit');
      const demoBetLimit = Object.hasOwn(data, 'demoBetLimit') ? Number(data.demoBetLimit) : Number(auth.row.demo_bet_limit || 0);
      if (!Number.isSafeInteger(demoBetLimit) || demoBetLimit < 0 || demoBetLimit > 100000) return send(res, 400, { error: 'Confira os limites demonstrativos.' });
      const limitsChanged = demoBetLimit !== Number(auth.row.demo_bet_limit || 0);
      const lastLimitsChange = Date.parse(auth.row.limits_updated_at || '');
      if (hasLimits && limitsChanged && Number.isFinite(lastLimitsChange) && Date.now() - lastLimitsChange < 24 * 60 * 60 * 1000) return send(res, 429, { error: 'Os limites só podem ser alterados uma vez a cada 24 horas.' });
      const patch = { display_name: displayName }; if (hasPhone) patch.phone = phone;
      if (hasLimits && limitsChanged) Object.assign(patch, { demo_bet_limit: demoBetLimit, limits_updated_at: new Date().toISOString() });
      const rows = await db('family_users', { method: 'PATCH', query: 'id=eq.' + auth.row.id, data: patch, prefer: 'return=representation' });
      return send(res, 200, { user: publicUser(rows?.[0] || { ...auth.row, ...patch }) });
    }
    if (p === '/api/support' && req.method === 'POST') {
      const data = await body(req); const message = String(data.message || '').trim().slice(0, 500);
      if (!message) return send(res, 400, { error: 'Escreva uma mensagem.' });
      const rows = await db('support_messages', { method: 'POST', data: { user_id: auth.row.id, email: auth.row.username, message }, prefer: 'return=representation' });
      return send(res, 201, { request: rows?.[0] || { message, created_at: new Date().toISOString() } });
    }
    if (p === '/api/admin/support' && req.method === 'GET') {
      if (auth.row.role !== 'admin') return send(res, 403, { error: 'Acesso restrito ao administrador.' });
      const rows = memoryMode ? memory.support.slice().reverse() : await db('support_messages', { query: 'select=id,email,message,created_at&order=created_at.desc&limit=100' });
      return send(res, 200, { messages: rows });
    }
    if (p === '/api/admin/settings' && req.method === 'GET') {
      if (auth.row.role !== 'admin') return send(res, 403, { error: 'Acesso restrito ao administrador.' });
      const settings = await readDemoSettings(); let carouselImages = []; try { carouselImages = JSON.parse(settings.banner_images || '[]'); } catch {}
      return send(res, 200, { settings: { bannerTitle: settings.banner_title || '', bannerImage: settings.banner_image || '', carouselImages: Array.isArray(carouselImages) ? carouselImages : [], tickerText: settings.ticker_text || '', footerPng1: settings.footer_png1 || '', footerPng2: settings.footer_png2 || '', footerPng3: settings.footer_png3 || '', missionTitle: settings.mission_title || '', missionText: settings.mission_text || '' } });
    }
    if (p === '/api/admin/settings' && req.method === 'POST') {
      if (auth.row.role !== 'admin') return send(res, 403, { error: 'Acesso restrito ao administrador.' });
      const data = await body(req); const bannerImage = String(data.bannerImage || '').trim().slice(0, 500);
      if (bannerImage && !(/^https?:\/\//i.test(bannerImage) || /^\/assets\/[a-z0-9._/-]+$/i.test(bannerImage))) return send(res, 400, { error: 'Use uma URL HTTP/HTTPS ou caminho dentro de /assets/.' });
      const previous = await readDemoSettings();
      const carouselImages = data.carouselImages === undefined ? (() => { try { return JSON.parse(previous.banner_images || '[]'); } catch { return []; } })() : (Array.isArray(data.carouselImages) ? data.carouselImages.slice(0, 5).map(value => String(value || '').trim().slice(0, 500)) : []);
      for (const img of carouselImages) if (img && !(/^https?:\/\//i.test(img) || /^\/assets\/[a-z0-9._/-]+$/i.test(img))) return send(res, 400, { error: 'Use URLs HTTP/HTTPS ou caminhos dentro de /assets/ nas imagens do carrossel.' });
      const footerPng1 = data.footerPng1 === undefined ? '' : String(data.footerPng1).trim().slice(0, 500);
      const footerPng2 = data.footerPng2 === undefined ? '' : String(data.footerPng2).trim().slice(0, 500);
      const footerPng3 = data.footerPng3 === undefined ? '' : String(data.footerPng3).trim().slice(0, 500);
      for (const img of [footerPng1, footerPng2, footerPng3]) if (img && !(/^https?:\/\//i.test(img) || /^\/assets\/[a-z0-9._/-]+$/i.test(img))) return send(res, 400, { error: 'Use uma URL HTTP/HTTPS ou caminho dentro de /assets/ para cada PNG.' });
      const settings = {
        id: 'main',
        banner_title: data.bannerTitle === undefined ? (previous.banner_title || '') : String(data.bannerTitle).trim().slice(0, 80),
        banner_image: data.bannerImage === undefined ? (previous.banner_image || '') : bannerImage,
        banner_images: JSON.stringify(carouselImages),
        ticker_text: data.tickerText === undefined ? (previous.ticker_text || '') : String(data.tickerText).trim().slice(0, 180),
        mission_title: data.missionTitle === undefined ? (previous.mission_title || '') : String(data.missionTitle).trim().slice(0, 80),
        mission_text: data.missionText === undefined ? (previous.mission_text || '') : String(data.missionText).trim().slice(0, 300),
        footer_png1: data.footerPng1 === undefined ? (previous.footer_png1 || '') : footerPng1,
        footer_png2: data.footerPng2 === undefined ? (previous.footer_png2 || '') : footerPng2,
        footer_png3: data.footerPng3 === undefined ? (previous.footer_png3 || '') : footerPng3,
        xip_key: previous.xip_key || ''
      };
      await db('demo_settings', { method: 'PATCH', query: 'id=eq.main', data: settings, prefer: 'return=representation' });
      return send(res, 200, { ok: true });
    }
    if (p === '/api/admin/ban' && req.method === 'POST') {
      if (auth.row.role !== 'admin') return send(res, 403, { error: 'Acesso restrito ao administrador.' });
      const data = await body(req); const userId = String(data.userId || ''); const duration = String(data.duration || '');
      if (!/^[0-9a-f-]{36}$/i.test(userId)) return send(res, 400, { error: 'Selecione uma conta.' });
      const target = (await db('family_users', { query: 'id=eq.' + userId + '&select=id,role,username' }))?.[0];
      if (!target || target.role !== 'member') return send(res, 400, { error: 'Selecione uma conta familiar válida.' });
      const patch = duration === 'unban' ? { is_banned: false, banned_until: null, ban_reason: '' } : { is_banned: true, banned_until: duration === 'permanent' ? null : new Date(Date.now() + Number(duration) * 86400000).toISOString(), ban_reason: String(data.reason || '').trim().slice(0, 160) };
      if (duration !== 'unban' && duration !== 'permanent' && !['1', '7', '30'].includes(duration)) return send(res, 400, { error: 'Escolha uma duração válida.' });
      await db('family_users', { method: 'PATCH', query: 'id=eq.' + userId, data: patch, prefer: 'return=representation' });
      return send(res, 200, { ok: true, username: target.username, isBanned: patch.is_banned });
    }    if (p === '/api/admin/users' && req.method === 'GET') {
      if (auth.row.role !== 'admin') return send(res, 403, { error: 'Acesso restrito ao administrador.' });
      const rows = await db('family_users', { query: 'select=id,username,display_name,account_id,role,credits,demo_bet_limit,limits_updated_at,is_banned,banned_until,ban_reason,created_at&order=created_at.asc' });
      return send(res, 200, { users: rows.map(publicUser) });
    }
    if (p === '/api/admin/credits' && req.method === 'POST') {
      if (auth.row.role !== 'admin') return send(res, 403, { error: 'Acesso restrito ao administrador.' });
      const data = await body(req); const amount = Number(data.amount); const note = String(data.note || '').slice(0, 160);
      if (!Number.isSafeInteger(amount) || amount < 1 || amount > 1000000 || !/^[0-9a-f-]{36}$/i.test(String(data.userId || ''))) return send(res, 400, { error: 'Confira usuário e quantidade de fichas.' });
      const balance = await rpc('admin_add_demo_credits', { p_admin_id: auth.row.id, p_user_id: data.userId, p_amount: amount, p_note: note });
      return send(res, 200, { credits: Number(balance) });
    }
    if (p === '/api/credits/history' && req.method === 'GET') {
      const q = new URLSearchParams({ select: 'amount,note,created_at', user_id: 'eq.' + auth.row.id, order: 'created_at.desc', limit: '30' });
      return send(res, 200, { entries: await db('credit_ledger', { query: q.toString() }) });
    }
    return send(res, 404, { error: 'not_found' });
  }
  if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, p);
  return send(res, 405, { error: 'method_not_allowed' });
}
const server = http.createServer((req, res) => { handle(req, res).catch(err => { console.error(err); if (!res.headersSent) send(res, err.status || 500, { error: err.status === 413 ? 'Pedido muito grande.' : 'Erro temporário no servidor.' }); else res.end(); }); });
server.listen(port, '0.0.0.0', () => console.log('Family demo server listening on ' + port));
