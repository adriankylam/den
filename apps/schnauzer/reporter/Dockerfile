FROM node:24-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
USER node
HEALTHCHECK --interval=60s --timeout=5s --start-period=90s --retries=3 CMD ["node", "src/healthcheck.js"]
CMD ["node", "src/main.js"]
