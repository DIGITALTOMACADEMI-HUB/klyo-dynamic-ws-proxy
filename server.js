import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';

const PORT = Number(process.env.PORT || 8080);
const TARGET_ADDR = (process.env.TARGET_ADDR || 'ws://162.248.100.35:10000').replace(/\/+$/, '');

const server = http.createServer((req, res) => {
  if (req.url === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, target: TARGET_ADDR }));
    return;
  }

  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Optimized Dynamic WS-to-WS Proxy is running.');
});

const wss = new WebSocketServer({
  noServer: true,
  perMessageDeflate: false,
});

server.on('upgrade', (req, socket, head) => {
  const path = req.url || '/vless';
  const targetUrl = TARGET_ADDR + (path.startsWith('/') ? path : '/' + path);

  if (!targetUrl.startsWith('ws://') && !targetUrl.startsWith('wss://')) {
    socket.write('HTTP/1.1 502 Bad Gateway\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (clientWs) => {
    const upstreamWs = new WebSocket(targetUrl, {
      perMessageDeflate: false,
      handshakeTimeout: 10000,
    });

    const cleanup = () => {
      try { clientWs.terminate(); } catch {}
      try { upstreamWs.terminate(); } catch {}
    };

    upstreamWs.on('open', () => {
      clientWs.on('message', (data) => {
        if (upstreamWs.readyState === WebSocket.OPEN) {
          upstreamWs.send(data);
        }
      });

      upstreamWs.on('message', (data) => {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(data);
        }
      });
    });

    clientWs.on('close', cleanup);
    clientWs.on('error', cleanup);
    upstreamWs.on('close', cleanup);
    upstreamWs.on('error', cleanup);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[ws-proxy] Listening on 0.0.0.0:${PORT}`);
  console.log(`[ws-proxy] Target: ${TARGET_ADDR}`);
});