# LifeCare web: build the React app, then serve the static build with nginx (which also proxies /api).

# ---- build ----
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
# --legacy-peer-deps: the lockfile pairs React 19 with packages that still declare React <= 18 peers.
RUN npm ci --legacy-peer-deps --no-audit --no-fund
COPY . .
# CI=false: CRA would otherwise fail the build on lint warnings when CI=true.
ENV CI=false \
    GENERATE_SOURCEMAP=false
RUN npm run build

# ---- serve ----
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/build /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
