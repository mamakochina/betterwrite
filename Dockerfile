# Builds the small computer that runs Better Write online.
# Node 24 has the built-in database (node:sqlite) that the app uses.
FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .
ENV NODE_ENV=production
ENV PORT=8080
# The permanent disk is mounted here (see fly.toml).
ENV DATA_DIR=/data
EXPOSE 8080
CMD ["node", "server.js"]
