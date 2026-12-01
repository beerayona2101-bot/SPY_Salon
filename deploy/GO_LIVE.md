# SPY Salon — Production Go-Live & Operations Runbook

## 1. Required Environment Variables (`backend/.env`)

| Variable | Requirement |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | `5000` (internal, behind Nginx) |
| `MONGO_URI` | MongoDB connection string (Atlas or authenticated replica set) |
| `JWT_SECRET` | **>= 64 bytes** random hex/base64 (`openssl rand -hex 64`) |
| `JWT_REFRESH_SECRET` | **>= 64 bytes** distinct random secret |
| `JWT_EXPIRE` | `15m` |
| `JWT_REFRESH_EXPIRE` | `7d` |
| `CORS_ORIGIN` | Exact comma-separated HTTPS origins (no `*` in production) |
| `RAZORPAY_KEY_ID` | Razorpay publishable key ID |
| `RAZORPAY_KEY_SECRET` | Razorpay key secret (server-only) |
| `PAYMENT_WEBHOOK_SECRET` | Razorpay webhook secret (server-only) |
| `TOTP_ENCRYPTION_KEY` | 32+ byte random key for encrypting admin/manager TOTP secrets |
| `REQUIRE_ADMIN_2FA` | `true` (enforces TOTP 2FA enrollment for `admin` & `manager`) |
| `BOOKING_CHANGE_CUTOFF_HOURS` | `2` (minimum hours before start for customer cancel/reschedule) |

---

## 2. Database Backup & Slot-Index Migration

1. **Take a full MongoDB backup before deploying**:
   ```bash
   mongodump --uri="$MONGO_URI" --out="/backups/spy_salon_$(date +%Y%m%d_%H%M%S)"
   ```
2. **Dry-run duplicate slot check** (read-only):
   ```bash
   cd backend
   node scripts/syncSlotIndex.js --dry-run
   ```
3. **Resolve any reported duplicate active `slotKeys`**, then sync the unique partial index:
   ```bash
   node scripts/syncSlotIndex.js
   ```

---

## 3. Nginx Configuration (Reverse Proxy)

- Block dotfiles (`/.env`, `/.git`), enforce rate limits, forward real client IP, and pass raw webhook bodies untouched:

```nginx
limit_req_zone $binary_remote_addr zone=api_limit:10m rate=20r/s;
limit_req_zone $binary_remote_addr zone=auth_limit:10m rate=5r/m;

server {
    listen 80;
    server_name hairsalon.speshway.site;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name hairsalon.speshway.site;

    # Block dotfiles (/.env, /.git, etc.)
    location ~ /\. {
        deny all;
        return 404;
    }

    # Payment webhooks: pass raw bytes untouched (no buffering/mutation)
    location ~ ^/api/v1/(membership|appointments)/webhook$ {
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_request_buffering off;
    }

    location /api/v1/auth/ {
        limit_req zone=auth_limit burst=10 nodelay;
        proxy_pass http://127.0.0.1:5000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location / {
        limit_req zone=api_limit burst=40 nodelay;
        proxy_pass http://127.0.0.1:5000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

---

## 4. Process Isolation (PM2 / Docker Non-Root), Firewall & Cloudflare

- **Non-root execution**: Run Node/PM2 under a dedicated unprivileged user (`spyapp`), never `root`:
  ```bash
  sudo useradd -r -s /bin/false spyapp
  sudo -u spyapp pm2 start ecosystem.config.js --env production
  ```
- **Firewall (`ufw`)**: Allow only `22/tcp`, `80/tcp`, `443/tcp`. Keep MongoDB (`27017`) and Node (`5000`) bound to `127.0.0.1` / private VPC.
- **Cloudflare**: Set SSL/TLS mode to **Full (strict)**, enable **Always Use HTTPS**, and restrict origin ingress to Cloudflare IP ranges where possible.

---

## 5. Razorpay Webhook URLs

Configure in Razorpay Dashboard -> Webhooks (with `PAYMENT_WEBHOOK_SECRET`):
- Membership payments: `https://hairsalon.speshway.site/api/v1/membership/webhook`
- Appointment payments: `https://hairsalon.speshway.site/api/v1/appointments/webhook`
- Events: `payment.captured`, `order.paid`

---

## 6. Mobile Release Steps (`mobile_app/`)

```bash
cd mobile_app
flutter pub get
flutter analyze
flutter test
flutter build appbundle --release --obfuscate --split-debug-info=build/symbols
```
Upload `build/app/outputs/bundle/release/app-release.aab` to Google Play Console and archive `build/symbols/` for crash symbolication.

---

## 7. Rollback Procedure

1. Switch PM2/Docker back to the previous release tag (`git checkout <prev-tag> && pm2 reload spy-salon-backend`).
2. If database state was corrupted, restore from the pre-deploy `mongodump`:
   ```bash
   mongorestore --uri="$MONGO_URI" --drop /backups/spy_salon_<timestamp>
   ```
3. Rotate `JWT_SECRET` / `JWT_REFRESH_SECRET` immediately if any secret exposure is suspected.
