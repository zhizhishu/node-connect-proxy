# node-connect-proxy

Minimal Node.js HTTP CONNECT proxy.

## Environment

- `PORT`: HTTP port, defaults to `3000`
- `PROXY_USER`: proxy username, defaults to `proxy`
- `PROXY_PASSWORD`: proxy password. If empty, authentication is disabled.

## Health check

```sh
curl http://127.0.0.1:3000/healthz
```
