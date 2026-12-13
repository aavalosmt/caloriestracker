# Se construye desde la RAÍZ del repo (contexto = caloriastracker/), porque la API
# reutiliza src/core y src/use_cases de la app de escritorio.
# En Railway: variable RAILWAY_DOCKERFILE_PATH=server/Dockerfile
FROM node:22-slim

WORKDIR /app/server
COPY server/package.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY src/core /app/src/core
COPY src/use_cases /app/src/use_cases
# Interfaz web: vistas y controladores compartidos con la app de escritorio
COPY src/views /app/src/views
COPY src/infrastructure/web /app/src/infrastructure/web
COPY src/infrastructure/api /app/src/infrastructure/api
COPY server/src ./src

ENV NODE_ENV=production
USER node
EXPOSE 3000
CMD ["sh", "-c", "node src/db/migrate.js && node src/index.js"]
