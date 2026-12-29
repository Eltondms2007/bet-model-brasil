FROM node:22-slim

ENV NODE_ENV=production
WORKDIR /app

COPY package.json ./
COPY index.html ./
COPY assets ./assets
COPY api ./api

EXPOSE 8080
CMD ["npm", "start"]
