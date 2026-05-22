FROM node:22-alpine

WORKDIR /app

ENV PORT=3000
ENV PROXY_USER=proxy
ENV PROXY_PASSWORD=

COPY server.js /app/server.js

EXPOSE 3000/tcp

CMD ["node", "/app/server.js"]
