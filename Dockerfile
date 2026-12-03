# EchoOS. Build a partir da raiz do repositório.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000
COPY --from=build /app ./
USER node
EXPOSE 3000
# Ao subir: aplica as migrações, configura o banco se estiver vazio e liga o app.
CMD ["npm", "run", "start:prod"]
