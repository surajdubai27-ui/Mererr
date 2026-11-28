FROM node:22-slim
WORKDIR /app
COPY . .
ENV NODE_ENV=production COOKIE_SECURE=true TRUST_PROXY=true PORT=3000 DB_PATH=/data/pitara.db UPLOAD_DIR=/data/uploads
# SITE_URL must be your real https URL; pass it at build time:  --build-arg SITE_URL=https://yourdomain.com
ARG SITE_URL=http://localhost:3000
RUN SITE_URL=$SITE_URL node tools/build.js
VOLUME /data
EXPOSE 3000
CMD ["node", "server/index.js"]
