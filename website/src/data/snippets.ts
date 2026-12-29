import { VERSION } from "../config";

export const c = {
  docker: `curl -fsSL https://get.docker.com | sh
docker compose version`,
  extract: `VERSION=${VERSION}   # use the latest version from the releases page
curl -fsSLO https://github.com/shahi-ferdous/nutmeg/releases/download/v$VERSION/nutmeg-$VERSION.tar.gz
curl -fsSLO https://github.com/shahi-ferdous/nutmeg/releases/download/v$VERSION/nutmeg-$VERSION.tar.gz.sha256
sha256sum -c nutmeg-$VERSION.tar.gz.sha256   # should print: OK
tar -xzf nutmeg-$VERSION.tar.gz
cd nutmeg-$VERSION`,
  proxy: `server {
    server_name tasks.example.com;
    client_max_body_size 25m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }

    # Operator panel: only your own IP (the bundled Caddy does this for you).
    location /admin {
        allow 127.0.0.1;
        allow YOUR.IP.ADDRESS;
        deny all;
        error_page 403 =404 @hidden;
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    }
    location @hidden { return 404; }
}`,
  certbot: `sudo ln -s /etc/nginx/sites-available/nutmeg /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d tasks.example.com`,
  setup: `./scripts/setup.sh`,
  logs: `docker compose ps
docker compose logs -f app`,
  admin: `docker compose run --rm --entrypoint "" migrate \\
  pnpm exec tsx scripts/admin.ts grant you@example.com "primary operator"`,
  cors: `[
  {
    "AllowedOrigins": ["https://tasks.example.com"],
    "AllowedMethods": ["GET", "PUT", "HEAD"],
    "AllowedHeaders": ["Content-Type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]`,
  r2: `R2_ACCOUNT_ID="your-cloudflare-account-id"
R2_ACCESS_KEY_ID="..."
R2_SECRET_ACCESS_KEY="..."
R2_BUCKET="nutmeg"`,
  s3: `R2_ENDPOINT="https://minio.example.com"
R2_ACCESS_KEY_ID="..."
R2_SECRET_ACCESS_KEY="..."
R2_BUCKET="nutmeg"
S3_REGION="us-east-1"
S3_FORCE_PATH_STYLE="true"   # MinIO`,
  smtp: `SMTP_HOST="smtp.example.com"
SMTP_PORT="587"
SMTP_USER="..."
SMTP_PASSWORD="..."
EMAIL_FROM="Nutmeg <no-reply@example.com>"`,
  apply: `docker compose up -d`,
  upgrade: `# from your install folder
./scripts/update.sh`,
  upgradeCheck: `./scripts/update.sh --check`,
  upgradeOld: `tar -xzf nutmeg-NEW.tar.gz --strip-components=1
docker compose up -d`,
  upgradeBuild: `docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build`,
  backupCopy: `# copy every backup to your own machine (run this on your computer)
scp -r you@your-server:~/nutmeg/backups ./nutmeg-backups`,
  backupList: `docker compose exec backup ls -lh /backups`,
  backupPull: `docker compose cp backup:/backups ./backups`,
  restore: `# 1. stop the app so nothing writes while you restore
docker compose stop app

# 2. empty the database's schemas, then load the backup
docker compose exec -T db psql -U nutmeg nutmeg -c "DROP SCHEMA public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;"
gunzip -c backups/nutmeg-manual-DATE.sql.gz | docker compose exec -T db psql -U nutmeg -v ON_ERROR_STOP=1 nutmeg

# 3. start again
docker compose up -d`,
  uploadsBackup: `# the uploads folder (only if you use this server's disk for files)
tar -czf nutmeg-uploads-$(date +%F).tar.gz uploads
# or sync it to another machine
rsync -a uploads/ you@backup-host:/backups/nutmeg-uploads/`,
  envBackup: `cp .env ~/nutmeg-env-backup   # then store it somewhere private (password manager, encrypted disk)`,
  manual: `# Node 24, pnpm and PostgreSQL 15+ required
export DATABASE_ADMIN_URL="postgres://owner:pw@localhost:5432/nutmeg"
export DATABASE_URL="postgres://nutmeg_app:apppw@localhost:5432/nutmeg"
export APP_DB_PASSWORD="apppw"
export BETTER_AUTH_SECRET="$(openssl rand -base64 32)"
export BETTER_AUTH_URL="https://tasks.example.com"
export NEXT_PUBLIC_APP_URL="https://tasks.example.com"
pnpm install --frozen-lockfile
pnpm db:migrate:prod
pnpm build
node .next/standalone/server.js   # or: pnpm start`,
  systemd: `[Unit]
Description=Nutmeg
After=network.target postgresql.service

[Service]
WorkingDirectory=/opt/nutmeg
EnvironmentFile=/opt/nutmeg/.env
Environment=NODE_ENV=production PORT=3000
ExecStart=/usr/bin/node .next/standalone/server.js
Restart=always
User=nutmeg

[Install]
WantedBy=multi-user.target`,
  remove: `docker compose down        # keep data
docker compose down -v     # DELETE all data too`,
};
