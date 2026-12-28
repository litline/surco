# Surco: the web with its API. The music and its transfers are of Vitral, which is another service.
#
# Built from artifacts, after `npm run build`: the context only holds what `.dockerignore` lets in. Nothing runs here, so
# it is built for any architecture without emulating it.
#   docker build -t surco .
FROM node:24-alpine

ARG VERSION=0.0.0
# Commit it is built from
ARG REVISION=
LABEL org.opencontainers.image.title="surco" \
      org.opencontainers.image.description="Music by invitation: your own records, kept in Vitral" \
      org.opencontainers.image.source="https://github.com/litline/surco" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${REVISION}"

WORKDIR /app

COPY healthcheck.mjs ./healthcheck.mjs
COPY dist ./dist

# APP_VERSION is shown in every screen and, with the commit, in /health-check
ENV NODE_ENV=production \
    SERVER_PORT=4500 \
    APP_VERSION=${VERSION} \
    APP_REVISION=${REVISION}

USER node

EXPOSE 4500

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["node", "healthcheck.mjs"]

CMD ["node", "dist/surco/server/server.mjs"]
