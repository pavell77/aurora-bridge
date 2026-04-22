FROM node:20-alpine

WORKDIR /usr/src/app

COPY app/package*.json ./

RUN npm install --include=dev

# Для надёжности
RUN npm install -g nodemon

CMD ["npm", "run", "dev"]