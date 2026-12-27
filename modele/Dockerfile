FROM node:24-alpine
WORKDIR /jeu
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY serveur.js ./
COPY public ./public
USER node
ENV PORT=8080
CMD ["node", "serveur.js"]
