'use strict';
const http = require('node:http');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const {atomicJSON, safeFile, readJSON} = require('./files');
const {scrub, INSTRUCTIONS} = require('./ai-tools');
const MODERN = '2026-07-28';
const LEGACY = ['2025-11-25', '2025-06-18', '2025-03-26'];
const VERSIONS = [MODERN, ...LEGACY];
const PREFIX = 'io.modelcontextprotocol/';
const BODY_LIMIT = 3 * 1024 * 1024, RESULT_LIMIT = 4 * 1024 * 1024;
const isObject = value => value && typeof value === 'object' && !Array.isArray(value);
function rpcError(code, message, status = 400, data) { return Object.assign(new Error(message), {rpcCode: code, status, data}); }
function encodedHeader(raw) {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  if (raw.startsWith('=?base64?') && raw.endsWith('?=')) {
    const data = raw.slice(9, -2), bytes = Buffer.from(data, 'base64');
    if (bytes.toString('base64') !== data) return null;
    try { return new TextDecoder('utf-8', {fatal: true}).decode(bytes); } catch { return null; }
  }
  return /^[\x20-\x7e]+$/.test(raw) ? raw : null;
}
class AIAccess {
  constructor({dataDir, tools, encrypt, decrypt, version, defaultPort = 39386, onChange = () => {}}) {
    Object.assign(this, {dataDir, tools, encrypt, decrypt, version, defaultPort, onChange});
    this.mode = 'off'; this.port = defaultPort; this.token = ''; this.encrypted = null;
    this.server = null; this.error = ''; this.sessions = new Map(); this.audit = [];
    this.active = 0; this.lastAccess = null; this.lastClient = ''; this.jobs = Promise.resolve(); this.generation = 0;
  }
  status() {
    const address = this.server?.address();
    return {mode: this.mode, port: this.port, running: Boolean(address), url: address ? `http://127.0.0.1:${address.port}/mcp` : '',
      error: this.error, activeCalls: this.active, lastAccess: this.lastAccess, lastClient: this.lastClient,
      tools: this.tools.list().length, audit: this.audit.slice(-12).reverse(), cloudConnected: false};
  }
  async init() {
    try {
      this.file = await safeFile(this.dataDir, 'ai-access.json', true);
      const stat = await fs.lstat(this.file).catch(e => e.code === 'ENOENT' ? null : Promise.reject(e));
      if (stat && (!stat.isFile() || stat.size > 32000)) throw new Error('Ungültige KI-Einstellungen.');
      const saved = await readJSON(this.file, null);
      if (!saved) return this.status();
      if (saved.schema !== 1 || !['off', 'read', 'edit'].includes(saved.mode)) throw new Error('Ungültige KI-Einstellungen.');
      this.validatePort(saved.port); this.port = saved.port;
      if (saved.encryptedToken) {
        if (typeof saved.encryptedToken !== 'string' || saved.encryptedToken.length > 20000 || !/^[A-Za-z0-9+/]+=*$/.test(saved.encryptedToken)) throw new Error('Ungültiger Zugriffsschlüssel.');
        this.encrypted = saved.encryptedToken; this.token = await this.decrypt(Buffer.from(this.encrypted, 'base64'));
        if (!/^[A-Za-z0-9_-]{43}$/.test(this.token)) throw new Error('Ungültiger Zugriffsschlüssel.');
      }
      if (saved.mode !== 'off') { if (!this.token) throw new Error('Zugriffsschlüssel fehlt.'); this.mode = saved.mode; await this.start(); }
    } catch (error) {
      this.mode = 'off'; this.token = ''; this.encrypted = null; await this.stop(); this.error = 'KI-Zugriff konnte nicht gestartet werden. Einstellungen erneut freigeben; bei einem belegten Port einen anderen wählen.';
    }
    return this.status();
  }
  validatePort(port) {
    if (!Number.isInteger(port) || port > 65535 || (port < 1024 && !(port === 0 && this.defaultPort === 0))) throw new Error('Bitte einen lokalen Port zwischen 1024 und 65535 wählen.');
  }
  configure(options, rotate = false) {
    const job = this.jobs.catch(() => {}).then(async () => {
      if (!isObject(options) || Object.keys(options).some(k => !['mode', 'port'].includes(k)) || !['off', 'read', 'edit'].includes(options.mode)) throw new Error('Ungültige KI-Zugriffsart.');
      const port = options.port === undefined ? this.port : options.port; this.validatePort(port);
      // Stop accepting work before waiting on disk. Existing authorized backend
      // transactions can still finish; no unsafe mid-commit cancellation.
      this.mode = 'off'; await this.stop(); this.error = '';
      try {
        if (rotate || (!this.token && options.mode !== 'off')) {
          const nextToken = crypto.randomBytes(32).toString('base64url');
          const encrypted = await this.encrypt(nextToken);
          if (!Buffer.isBuffer(encrypted) || !encrypted.length) throw new Error('Sichere Schlüsselspeicherung ist nicht verfügbar.');
          this.token = nextToken; this.encrypted = encrypted.toString('base64');
        }
        this.port = port; this.file = await safeFile(this.dataDir, 'ai-access.json', true);
        await atomicJSON(this.file, {schema: 1, mode: options.mode, port, encryptedToken: this.encrypted});
        this.mode = options.mode;
        if (this.mode !== 'off') await this.start();
        this.onChange(); return this.status();
      } catch (error) {
        this.mode = 'off'; await this.stop();
        this.error = error.code === 'EADDRINUSE' ? 'Der lokale KI-Port ist bereits belegt. Bitte einen anderen Port wählen.' : 'KI-Einstellungen konnten nicht gespeichert oder gestartet werden. Der Zugriff ist für diesen Lauf aus; vor einem Neustart erneut prüfen.';
        this.onChange(); throw new Error(this.error);
      }
    });
    this.jobs = job.catch(() => {}); return job;
  }
  connectionConfig() {
    const s = this.status(); if (!s.running || !this.token || this.mode === 'off') throw new Error('Zuerst KI-Zugriff freigeben.');
    return `[mcp_servers.modharbor]\nurl = "${s.url}"\nhttp_headers = { Authorization = "Bearer ${this.token}" }\ntool_timeout_sec = 180\n`;
  }
  async start() {
    const server = http.createServer({maxHeaderSize: 8192}, (req, res) => { this.request(req, res).catch(() => { if (!res.destroyed && !res.writableEnded) this.send(res, 500, {jsonrpc: '2.0', id: null, error: {code: -32603, message: 'Interner KI-Schnittstellenfehler.'}}); }); });
    server.maxConnections = 16; server.requestTimeout = 15000; server.headersTimeout = 10000; server.keepAliveTimeout = 3000;
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(this.port, '127.0.0.1', resolve); });
    server.on('error', () => { this.error = 'Die lokale KI-Verbindung wurde unterbrochen.'; this.onChange(); });
    this.server = server; this.generation++;
  }
  async stop() {
    this.generation++; this.sessions.clear(); this.tools.catalog.clear(); this.tools.plans.clear();
    const server = this.server; this.server = null;
    if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections?.(); });
  }
  send(res, status, body, extra = {}) {
    if (res.destroyed || res.writableEnded) return;
    let bytes = body === undefined ? '' : JSON.stringify(body);
    if (Buffer.byteLength(bytes) > RESULT_LIMIT) { status = 500; bytes = JSON.stringify({jsonrpc: '2.0', id: body?.id ?? null, error: {code: -32603, message: 'Antwort zu groß. Bitte ein einzelnes Profil beziehungsweise eine einzelne Config abfragen.'}}); }
    res.writeHead(status, {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra}); res.end(bytes);
  }
  async body(req) {
    const parts = []; let bytes = 0;
    for await (const chunk of req) { bytes += chunk.length; if (bytes > BODY_LIMIT) throw rpcError(-32600, 'Anfrage zu groß.', 413); parts.push(chunk); }
    try { return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(Buffer.concat(parts))); }
    catch { throw rpcError(-32700, 'Ungültiges JSON.'); }
  }
  authorize(req) {
    const address = this.server?.address();
    if (!address || this.mode === 'off') throw rpcError(-32000, 'KI-Zugriff ausgeschaltet.', 503);
    if (req.url !== '/mcp') throw rpcError(-32600, 'Unbekannter Endpunkt.', 404);
    if (req.headers.host !== `127.0.0.1:${address.port}` || req.headers.origin !== undefined) throw rpcError(-32000, 'Dieser Ursprung ist nicht freigegeben.', 403);
    const raw = req.headers.authorization, supplied = typeof raw === 'string' && /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(raw)?.[1];
    if (!supplied || !this.token || !crypto.timingSafeEqual(Buffer.from(supplied), Buffer.from(this.token))) throw rpcError(-32000, 'Lokaler Zugriffsschlüssel fehlt oder ist ungültig.', 401);
  }
  session(id) {
    for (const [key, value] of this.sessions) if (value.until < Date.now()) this.sessions.delete(key);
    return typeof id === 'string' && this.sessions.get(id);
  }
  metadata(req, message) {
    const params = message.params || {}, meta = params._meta;
    const version = isObject(meta) && meta[PREFIX + 'protocolVersion'];
    if (version || req.headers['mcp-protocol-version'] === MODERN) {
      if (typeof version !== 'string' || req.headers['mcp-protocol-version'] !== version || req.headers['mcp-method'] !== message.method
        || (message.method === 'tools/call' && encodedHeader(req.headers['mcp-name']) !== params.name)) throw rpcError(-32020, 'HeaderMismatch');
      if (version !== MODERN) throw rpcError(-32022, 'Unsupported protocol version', 400, {supported: VERSIONS, requested: version});
      const client = meta[PREFIX + 'clientInfo'], capabilities = meta[PREFIX + 'clientCapabilities'];
      if (!isObject(client) || typeof client.name !== 'string' || !client.name || client.name.length > 100 || typeof client.version !== 'string' || client.version.length > 100 || !isObject(capabilities)) throw rpcError(-32602, 'Ungültige MCP-Client-Metadaten.');
      return {modern: true, client: client.name, version};
    }
    if (message.method === 'initialize') return {modern: false, version: params.protocolVersion};
    const session = this.session(req.headers['mcp-session-id']);
    if (!session) throw rpcError(-32000, 'MCP-Sitzung fehlt oder ist abgelaufen. Neu initialisieren.', 404);
    const header = req.headers['mcp-protocol-version'];
    if (header && header !== session.version) throw rpcError(-32022, 'Unsupported protocol version', 400, {supported: VERSIONS, requested: header});
    session.until = Date.now() + 30 * 60 * 1000;
    return {modern: false, version: session.version, client: session.client, session};
  }
  async request(req, res) {
    let id = null, counted = false, auditName = null, generation = this.generation;
    try {
      this.authorize(req);
      if (req.method === 'DELETE') {
        if (!this.session(req.headers['mcp-session-id'])) throw rpcError(-32000, 'MCP-Sitzung nicht gefunden.', 404);
        this.sessions.delete(req.headers['mcp-session-id']); return this.send(res, 204);
      }
      if (req.method !== 'POST') throw rpcError(-32600, 'HTTP POST erforderlich.', 405);
      if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw rpcError(-32600, 'Content-Type application/json erforderlich.', 415);
      const accept = req.headers.accept || '';
      const accepted = accept.split(',').map(v => v.trim().split(';')[0].toLowerCase());
      if (!accepted.includes('application/json') || !accepted.includes('text/event-stream')) throw rpcError(-32600, 'MCP Accept-Header fehlt.', 406);
      if (this.active >= 8) throw rpcError(-32000, 'Zu viele gleichzeitige KI-Anfragen.', 429);
      this.active++; counted = true;
      const message = await this.body(req);
      if (!isObject(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string' || message.method.length > 100 || (message.params !== undefined && !isObject(message.params)) || Object.hasOwn(message, 'result') || Object.hasOwn(message, 'error')) throw rpcError(-32600, 'Ungültiger JSON-RPC-Auftrag.');
      const notification = !Object.hasOwn(message, 'id');
      if (!notification && !(typeof message.id === 'string' && message.id.length <= 128) && !Number.isSafeInteger(message.id)) throw rpcError(-32600, 'Ungültige Anfrage-ID.');
      id = notification ? null : message.id;
      const params = message.params || {}, info = this.metadata(req, message);
      this.lastAccess = new Date().toISOString();
      if (info.client) this.lastClient = scrub(info.client).replaceAll(this.token, '[entfernt]').slice(0, 100);
      const complete = result => info.modern ? {resultType: 'complete', ...result} : result;
      let result;
      if (message.method === 'initialize') {
        if (notification) throw rpcError(-32600, 'Initialisierung benötigt eine Anfrage-ID.');
        if (typeof params.protocolVersion !== 'string' || !isObject(params.capabilities) || !isObject(params.clientInfo) || typeof params.clientInfo.name !== 'string' || params.clientInfo.name.length > 100) throw rpcError(-32602, 'Ungültige Initialisierung.');
        this.session('');
        if (this.sessions.size >= 16) throw rpcError(-32000, 'Zu viele MCP-Sitzungen.', 429);
        const version = LEGACY.includes(params.protocolVersion) ? params.protocolVersion : LEGACY[0], sessionId = crypto.randomUUID();
        this.sessions.set(sessionId, {version, client: params.clientInfo.name, ready: false, until: Date.now() + 30 * 60 * 1000});
        return this.send(res, 200, {jsonrpc: '2.0', id, result: {protocolVersion: version, capabilities: {tools: {listChanged: false}}, serverInfo: {name: 'ModHarbor', version: this.version}, instructions: INSTRUCTIONS}}, {'Mcp-Session-Id': sessionId});
      }
      if (notification) {
        if (!info.modern && message.method === 'notifications/initialized') { info.session.ready = true; return this.send(res, 202); }
        if (!info.modern && message.method === 'notifications/cancelled') return this.send(res, 202);
        throw rpcError(-32601, 'Unbekannte Benachrichtigung.');
      }
      if (!info.modern && !info.session.ready && message.method !== 'ping') throw rpcError(-32000, 'MCP-Initialisierung ist noch nicht abgeschlossen.');
      if (message.method === 'server/discover') result = {supportedVersions: VERSIONS, capabilities: {tools: {}}, _meta: {[PREFIX + 'serverInfo']: {name: 'ModHarbor', version: this.version}}, instructions: INSTRUCTIONS};
      else if (message.method === 'ping') result = {};
      else if (message.method === 'tools/list') result = {tools: this.tools.list()};
      else if (message.method === 'tools/call') {
        if (typeof params.name !== 'string' || params.name.length > 100 || !isObject(params.arguments)) throw rpcError(-32602, 'Werkzeugname oder Argumente fehlen.');
        if (this.tools.definitions.has(params.name)) auditName = params.name;
        try {
          const data = (await this.tools.call(params.name, params.arguments)) ?? null;
          if (generation !== this.generation || this.mode === 'off') throw new Error('Zugriff wurde während des Auftrags beendet. Bereits gestartete Änderungen können abgeschlossen sein.');
          result = {content: [{type: 'text', text: JSON.stringify(data)}], structuredContent: isObject(data) ? data : {data}, isError: false};
        } catch (error) {
          if (error.rpcCode) throw error;
          result = {content: [{type: 'text', text: scrub(error.message || 'Auftrag fehlgeschlagen.')}], isError: true};
        }
      } else throw rpcError(-32601, 'Method not found', info.modern ? 404 : 200);
      if (auditName) this.record(auditName, result.isError ? 'error' : 'done');
      this.send(res, 200, {jsonrpc: '2.0', id, result: complete(result)});
    } catch (error) {
      if (auditName) this.record(auditName, 'error');
      this.send(res, error.status || 400, {jsonrpc: '2.0', id, error: {code: error.rpcCode || -32603, message: scrub(error.message || 'Auftrag fehlgeschlagen.'), ...(error.data ? {data: error.data} : {})}}, error.status === 401 ? {'WWW-Authenticate': 'Bearer realm="ModHarbor"'} : {});
    } finally { if (counted) this.active--; this.onChange(); }
  }
  record(tool, outcome) {
    this.audit.push({at: new Date().toISOString(), tool, outcome}); if (this.audit.length > 100) this.audit.shift();
  }
}
module.exports = {AIAccess, MODERN, LEGACY, VERSIONS, encodedHeader};
