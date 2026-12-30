FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci -w server --include-workspace-root=false
COPY server server
RUN npm run build -w server && npm prune -w server --omit=dev --include-workspace-root=false

FROM node:24-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/server server
RUN mkdir -p /app/uploads && chown node:node /app/uploads
USER node
WORKDIR /app/server
EXPOSE 4000
CMD ["node", "dist/index.js"]
