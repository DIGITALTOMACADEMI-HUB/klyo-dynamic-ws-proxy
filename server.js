import http from 'node:http';
import { pipeline } from 'node:stream';
import { WebSocketServer, WebSocket, createWebSocketStream } from 'ws';

const PORT = Number(process.env.PORT || 8080);
const DEFAULT_TARGET_WS = (process.env.DEFAULT_TARGET_WS || 'ws://127.0.0.1:10000').replace(/\/+$/, '');

function loadRoutes() {
  const raw = process.env.ROUTES_JSON;
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    console.error('[proxy] Invalid ROUTES_JSON:', err.message);
    return {};
  }
}

const ROUTES = loadRoutes();

/**
 * Resolves the upstream WebSocket URL from the incoming request path.
 * Supports exact path mapping in ROUTES_JSON (e.g. "/revendeur1")
 * or falls back to DEFAULT_TARGET_WS + incoming path.
 */
function resolveUpstreamUrl(reqUrl = '/') {
  const cleanPath = reqUrl.split('?')[0] || '/';
  if (ROUTES[cleanPath]) {
    return ROUTES[cleanPath];
  }
  return `${DEFAULT_TARGET_WS}${reqUrl.startsWith('/') ? reqUrl : `/${reqUrl}`}`;
}

const server = http.createServer((req, res) => {
  if (req.url === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, uptimeSec: Math.round(process.uptime()) }));
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end('Optimized Dynamic WS-to-WS Proxy is running.\n');
});

const wss = new WebSocketServer({
  noServer: true,
  perMessageDeflate: false,
});

server.on('upgrade', (req, socket, head) => {
  socket.setNoDelay(true);

  const upstreamUrl = resolveUpstreamUrl(req.url || '/');
  if (!upstreamUrl || (!upstreamUrl.startsWith('ws://') && !upstreamUrl.startsWith('wss://'))) {
    socket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (clientWs) => {
    const upstreamWs = new WebSocket(upstreamUrl, {
      perMessageDeflate: false,
      handshakeTimeout: 10000,
      rejectUnauthorized: false,
      headers: {
        'X-Forwarded-For': req.headers['x-forwarded-for'] || req.socket.remoteAddress || '',
        'X-Original-Host': req.headers.host || '',
      },
    });

    let closed = false;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      try { clientWs.close(); } catch {}
      try { upstreamWs.close(); } catch {}
    };

    upstreamWs.once('open', () => {
      const clientStream = createWebSocketStream(clientWs, { emitClose: true });
      const upstreamStream = createWebSocketStream(upstreamWs, { emitClose: true });

      pipeline(clientStream, upstreamStream, () => cleanup());
      pipeline(upstreamStream, clientStream, () => cleanup());
    });

    upstreamWs.on('error', () => cleanup());
    upstreamWs.on('close', () => cleanup());
    clientWs.on('error', () => cleanup());
    clientWs.on('close', () => cleanup());
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[ws-proxy] Listening on 0.0.0.0:${PORT}`);
  console.log(`[ws-proxy] Default target: ${DEFAULT_TARGET_WS}`);
  console.log(`[ws-proxy] Custom routes: ${Object.keys(ROUTES).length}`);
});
