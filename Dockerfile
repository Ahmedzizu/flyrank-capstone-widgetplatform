FROM node:20-alpine

WORKDIR /app

# Install all deps (nodemon is needed for `npm run dev` in the compose setup).
COPY package*.json ./
RUN npm install

COPY . .

EXPOSE 3000

CMD ["npm", "run", "dev"]
