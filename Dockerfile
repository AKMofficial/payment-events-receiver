FROM node:26.15.1-trixie-slim AS build
WORKDIR /app
RUN npm install --global pnpm@12.30.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN pnpm build && pnpm prune --prod

FROM node:26.15.1-trixie-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json schema.sql ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
# The migration runs from the same image, as dist/migrate.js.
CMD ["node", "--enable-source-maps", "dist/main.js"]
