FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && mkdir -p uploads && chown node:node uploads
USER node
ENV NODE_ENV=production HOST=0.0.0.0 PORT=5210
EXPOSE 5210
# Sem npm no meio: o sinal de desligar chega direto ao servidor.
CMD ["node", "--import", "tsx", "server/index.ts"]
