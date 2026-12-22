import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';

http.globalAgent.maxSockets = Infinity;

const PORT = Number(process.env.PORT || 8080);
const DEFAULT_TARGET_WS = (process.env.DEFAULT_TARGET_WS || 'ws://162.248.100.35:10000').replace(/\/+$/, '');
const HIGH_WATER_BYTES = 4 * 1024 * 1024;

const LANDING_HTML = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>mrtom</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      background: #09090b;
      color: #fafafa;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
      overflow: hidden;
    }
    .glow {
      position: fixed;
      width: 420px;
      height: 420px;
      border-radius: 50%;
      background: radial-gradient(circle, rgba(255,255,255,0.09) 0%, rgba(255,255,255,0) 70%);
      pointer-events: none;
      animation: pulseGlow 6s ease-in-out infinite;
    }
    .card {
      position: relative;
      width: 100%;
      max-width: 390px;
      background: #ffffff;
      color: #09090b;
      border-radius: 24px;
      padding: 36px 28px;
      box-shadow: 0 25px 60px rgba(0, 0, 0, 0.55);
      text-align: center;
      animation: cardEnter 550ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 56px;
      height: 56px;
      border-radius: 16px;
      background: #09090b;
      color: #ffffff;
      font-size: 20px;
      font-weight: 800;
      letter-spacing: -0.03em;
      margin-bottom: 18px;
      animation: floatLogo 4s ease-in-out infinite;
    }
    h1 {
      font-size: 28px;
      font-weight: 800;
      letter-spacing: -0.03em;
      color: #09090b;
      margin-bottom: 26px;
    }
    .links {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .btn {
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      padding: 15px 18px;
      border-radius: 14px;
      text-decoration: none;
      font-size: 15px;
      font-weight: 700;
      transition: transform 180ms ease, box-shadow 180ms ease, background-color 180ms ease;
    }
    .btn:hover {
      transform: translateY(-2px);
    }
    .btn:active {
      transform: translateY(0);
    }
    .btn-wa {
      background: #09090b;
      color: #ffffff;
      box-shadow: 0 8px 20px rgba(9, 9, 11, 0.18);
    }
    .btn-wa:hover {
      background: #18181b;
    }
    .btn-tg {
      background: #f4f4f5;
      color: #09090b;
      border: 1px solid #e4e4e7;
    }
    .btn-tg:hover {
      background: #e4e4e7;
    }
    .btn-label {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .btn-val {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 13px;
      opacity: 0.85;
    }
    @keyframes cardEnter {
      from { opacity: 0; transform: translateY(18px) scale(0.97); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    @keyframes floatLogo {
      0%, 100% { transform: translateY(0); }
      50% { transform: translateY(-4px); }
    }
    @keyframes pulseGlow {
      0%, 100% { transform: scale(1); opacity: 0.75; }
      50% { transform: scale(1.15); opacity: 1; }
    }
  </style>
</head>
<body>
  <div class="glow"></div>
  <main class="card">
    <div class="badge">tom</div>
    <h1>mrtom</h1>
    <div class="links">
      <a class="btn btn-wa" href="https://wa.me/237654145540" target="_blank" rel="noopener noreferrer">
        <span class="btn-label">WhatsApp</span>
        <span class="btn-val">237654145540</span>
      </a>
      <a class="btn btn-tg" href="https://t.me/scotpro3" target="_blank" rel="noopener noreferrer">
        <span class="btn-label">Telegram</span>
        <span class="btn-val">@scotpro3</span>
      </a>
    </div>
  </main>
</body>
</html>`;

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
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(LANDING_HTML);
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
      rejectUnauthorized: process.env.ALLOW_INSECURE_TLS === 'false',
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
});