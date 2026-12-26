import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';

http.globalAgent.maxSockets = Infinity;

const PORT = Number(process.env.PORT || 8080);
const DEFAULT_TARGET_WS = (process.env.DEFAULT_TARGET_WS || 'ws://162.248.100.47:10000').replace(/\/+$/, '');
const HIGH_WATER_BYTES = 4 * 1024 * 1024; // 4 MB backpressure threshold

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

server.maxConnections = 0;
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

const wss = new WebSocketServer({
  noServer: true,
  perMessageDeflate: false,
  maxPayload: 16 * 1024 * 1024,
});

function tuneSocket(sock) {
  if (!sock) return;
  try {
    sock.setNoDelay(true);
    sock.setKeepAlive(true, 15000);
  } catch {}
}

server.on('upgrade', (req, socket, head) => {
  tuneSocket(socket);

  const upstreamUrl = resolveUpstreamUrl(req.url || '/');
  if (!upstreamUrl || (!upstreamUrl.startsWith('ws://') && !upstreamUrl.startsWith('wss://'))) {
    socket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (clientWs) => {
    const upstreamWs = new WebSocket(upstreamUrl, {
      perMessageDeflate: false,
      maxPayload: 16 * 1024 * 1024,
      handshakeTimeout: 10000,
      rejectUnauthorized: false,
    });

    const pendingQueue = [];
    let closed = false;
    let pingTimer = null;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      if (pingTimer) {
        clearInterval(pingTimer);
        pingTimer = null;
      }
      pendingQueue.length = 0;
      try {
        if (clientWs.readyState === WebSocket.OPEN || clientWs.readyState === WebSocket.CONNECTING) {
          clientWs.terminate();
        }
      } catch {}
      try {
        if (upstreamWs.readyState === WebSocket.OPEN || upstreamWs.readyState === WebSocket.CONNECTING) {
          upstreamWs.terminate();
        }
      } catch {}
    };

    const forward = (src, dst, data, isBinary) => {
      if (closed || dst.readyState !== WebSocket.OPEN) return;
      if (dst.bufferedAmount > HIGH_WATER_BYTES) {
        src._socket?.pause();
        dst.send(data, { binary: isBinary }, () => {
          if (!closed && dst.bufferedAmount < HIGH_WATER_BYTES / 2) {
            src._socket?.resume();
          }
        });
      } else {
        dst.send(data, { binary: isBinary });
      }
    };

    clientWs.on('message', (data, isBinary) => {
      if (closed) return;
      if (upstreamWs.readyState === WebSocket.OPEN) {
        forward(clientWs, upstreamWs, data, isBinary);
      } else if (upstreamWs.readyState === WebSocket.CONNECTING && pendingQueue.length < 64) {
        pendingQueue.push([data, isBinary]);
      }
    });

    upstreamWs.once('open', () => {
      tuneSocket(upstreamWs._socket);
      tuneSocket(clientWs._socket);
      pingTimer = setInterval(() => {
        if (closed) return;
        try {
          if (clientWs.readyState === WebSocket.OPEN) clientWs.ping();
          if (upstreamWs.readyState === WebSocket.OPEN) upstreamWs.ping();
        } catch {}
      }, 25000);
      while (pendingQueue.length > 0 && !closed) {
        const [data, isBinary] = pendingQueue.shift();
        forward(clientWs, upstreamWs, data, isBinary);
      }
    });

    upstreamWs.on('message', (data, isBinary) => {
      forward(upstreamWs, clientWs, data, isBinary);
    });

    upstreamWs.on('error', cleanup);
    upstreamWs.on('close', cleanup);
    clientWs.on('error', cleanup);
    clientWs.on('close', cleanup);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[ws-proxy] Listening on 0.0.0.0:${PORT}`);
  console.log(`[ws-proxy] Default target: ${DEFAULT_TARGET_WS}`);
  console.log(`[ws-proxy] Custom routes: ${Object.keys(ROUTES).length}`);
});
