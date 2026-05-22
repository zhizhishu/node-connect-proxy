const http = require('node:http');
const https = require('node:https');
const net = require('node:net');
const { Buffer } = require('node:buffer');

const port = Number(process.env.PORT || 3000);
const user = process.env.PROXY_USER || 'proxy';
const password = process.env.PROXY_PASSWORD || '';
const requireAuth = Boolean(password);

function parseBasicAuth(header) {
  if (!header || !header.startsWith('Basic ')) return null;
  try {
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
    const splitAt = decoded.indexOf(':');
    if (splitAt < 0) return null;
    return {
      user: decoded.slice(0, splitAt),
      password: decoded.slice(splitAt + 1),
    };
  } catch {
    return null;
  }
}

function isAuthorized(req) {
  if (!requireAuth) return true;
  const auth = parseBasicAuth(req.headers['proxy-authorization']);
  return auth && auth.user === user && auth.password === password;
}

function deny(socket, code, message, headers = {}) {
  const reason = message || http.STATUS_CODES[code] || 'Error';
  const extra = Object.entries(headers).map(([key, value]) => `${key}: ${value}\r\n`).join('');
  socket.write(`HTTP/1.1 ${code} ${reason}\r\n${extra}Connection: close\r\n\r\n`);
  socket.destroy();
}

const server = http.createServer((req, res) => {
  if (req.url === '/healthz') {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('ok\n');
    return;
  }

  if (!isAuthorized(req)) {
    res.writeHead(407, {
      'content-type': 'text/plain; charset=utf-8',
      'proxy-authenticate': 'Basic realm="node-connect-proxy"',
    });
    res.end('Proxy Authentication Required\n');
    return;
  }

  let target;
  try {
    target = new URL(req.url);
  } catch {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Expected absolute proxy URL\n');
    return;
  }

  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Unsupported proxy URL scheme\n');
    return;
  }

  const client = target.protocol === 'https:' ? https : http;
  const headers = { ...req.headers };
  delete headers['proxy-authorization'];
  delete headers['proxy-connection'];
  headers.host = target.host;

  const upstream = client.request(target, {
    method: req.method,
    headers,
    timeout: 120000,
  }, upstreamRes => {
    res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers);
    upstreamRes.pipe(res);
  });

  upstream.on('timeout', () => upstream.destroy(new Error('upstream timeout')));
  upstream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' });
    }
    res.end('Bad Gateway\n');
  });

  req.pipe(upstream);
});

server.on('connect', (req, clientSocket, head) => {
  if (!isAuthorized(req)) {
    deny(clientSocket, 407, 'Proxy Authentication Required', {
      'Proxy-Authenticate': 'Basic realm="node-connect-proxy"',
    });
    return;
  }

  const [host, portText] = req.url.split(':');
  const targetPort = Number(portText || 443);

  if (!host || !Number.isInteger(targetPort) || targetPort <= 0 || targetPort > 65535) {
    deny(clientSocket, 400, 'Bad Request');
    return;
  }

  const upstream = net.connect(targetPort, host, () => {
    clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    if (head && head.length) upstream.write(head);
    upstream.pipe(clientSocket);
    clientSocket.pipe(upstream);
  });

  upstream.setTimeout(120000);

  upstream.on('timeout', () => {
    upstream.destroy();
    clientSocket.destroy();
  });

  upstream.on('error', () => {
    if (!clientSocket.destroyed) deny(clientSocket, 502, 'Bad Gateway');
  });

  clientSocket.on('error', () => upstream.destroy());
});

server.listen(port, '0.0.0.0', () => {
  console.log(`HTTP CONNECT proxy listening on 0.0.0.0:${port}`);
  console.log(requireAuth ? `Proxy auth enabled for user ${user}` : 'Proxy auth disabled');
});
