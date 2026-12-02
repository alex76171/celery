FROM node:22-alpine
WORKDIR /lessn
COPY package.json ./
COPY server ./server
COPY public ./public
COPY builds ./builds
RUN mkdir -p data server/config server/db server/logs && chown -R node:node /lessn
ENV PORT=8787 LESSN_TRUST_PROXY=1
# everything that changes at runtime lives in these folders: keep them on a volume
VOLUME ["/lessn/data", "/lessn/builds", "/lessn/public/design", "/lessn/server/config", "/lessn/server/db", "/lessn/server/logs"]
EXPOSE 8787
USER node
CMD ["node", "server/server.js"]
