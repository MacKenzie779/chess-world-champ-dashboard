#!/usr/bin/env bash
# Deploy (or update) the dashboard on an Ubuntu host that runs nginx + certbot.
# Run from anywhere inside the repository:  sudo deploy/install.sh <domain>
set -euo pipefail

DOMAIN="${1:?usage: sudo deploy/install.sh <domain>   e.g. chess.example.com}"
PORT="${PORT:-8080}"
NAME="wcc-dashboard"
SITE="/etc/nginx/sites-available/$NAME"
cd "$(dirname "$0")/.."

[ "$(id -u)" -eq 0 ] || { echo "Please run with sudo." >&2; exit 1; }

render() { sed -e "s/__DOMAIN__/$DOMAIN/g" -e "s/__PORT__/$PORT/g" "$1" > "$SITE"; ln -sf "$SITE" "/etc/nginx/sites-enabled/$NAME"; }
reload_nginx() { nginx -t && systemctl reload nginx; }

echo "==> Building and starting the container"
docker compose up -d --build

echo "==> Waiting for the container on 127.0.0.1:$PORT"
for _ in $(seq 1 30); do curl -fsS -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 1; done
curl -fsS -o /dev/null "http://127.0.0.1:$PORT/" || { echo "The container does not answer on port $PORT." >&2; exit 1; }

if [ ! -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ]; then
  echo "==> Temporary HTTP site for the certificate challenge"
  render deploy/nginx-site-http.conf.template
  reload_nginx
  echo "==> Requesting the Let's Encrypt certificate for $DOMAIN"
  certbot certonly --nginx -d "$DOMAIN" --non-interactive
fi

echo "==> HTTPS site"
render deploy/nginx-site.conf.template
reload_nginx

echo "==> Done: https://$DOMAIN"
