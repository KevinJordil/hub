FROM node:24-alpine AS commun
WORKDIR /hub
ENV NODE_ENV=production NODE_NO_WARNINGS=1

FROM commun AS hub
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && mkdir -p /donnees && chown node:node /donnees
COPY serveur ./serveur
COPY public ./public
USER node
ENV PORT=8080 BASE=/donnees/hub.db JEUX=/jeux ATELIER=http://atelier:8090 CLE_ATELIER=/cle/atelier
EXPOSE 8080
HEALTHCHECK --interval=20s --timeout=4s --start-period=10s CMD wget -qO /dev/null http://127.0.0.1:8080/sante || exit 1
CMD ["node", "serveur/index.ts"]

FROM commun AS atelier
RUN apk add --no-cache git docker-cli docker-cli-buildx
COPY package.json ./
COPY serveur ./serveur
COPY atelier ./atelier
COPY catalogue ./catalogue
COPY modele ./modele
CMD ["node", "atelier/index.ts"]
