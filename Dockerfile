#--- Stage 1: Build the application ---
FROM node:22-slim AS build

WORKDIR /usr/src/app

COPY package.json package-lock.json tsconfig.json ./
RUN npm install

COPY . .
RUN npm run build

#--- Stage 2: Create production Lambda runtime image ---
FROM public.ecr.aws/lambda/nodejs:22.2025.05.04.04-arm64 AS deploy

ARG BUILD_TAG
ENV BUILD_TAG=${BUILD_TAG}
ENV NODE_OPTIONS="--enable-source-maps"

COPY --from=build /usr/src/app/build/ ./

CMD ["handler.handler"]
