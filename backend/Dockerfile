FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY src ./src
COPY scripts ./scripts
COPY tests ./tests
COPY schema.sql ./schema.sql
CMD ["npm", "start"]
