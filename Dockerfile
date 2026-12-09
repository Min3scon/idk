FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
# Installs devDependencies too (tsx, vite, typescript) because NODE_ENV is not "production".
RUN npm ci
COPY . .
RUN npm run build
ENV PORT=8787
EXPOSE 8787
CMD ["npx", "tsx", "server/index.ts"]
