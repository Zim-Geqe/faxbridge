#!/bin/bash
# =============================================================================
# FaxBridge: automated Docker deploy for a shared VPS.
#   First deploy:  sudo ./deploy.sh
#   Update:        sudo ./deploy.sh --update      (git pull, rebuild, migrate, restart)
#
# Safe on a busy server: it only touches the "faxbridge-prod" compose project, its own
# nginx site file and its own certificate. It never prunes images, never stops other
# containers and never edits other nginx sites. Host ports are 127.0.0.1:4600 (app) and
# 127.0.0.1:4601 (receiver); it refuses to start if something else already uses them.
# =============================================================================

set -euo pipefail

DOMAIN="${DOMAIN:-faxbridge.fastlaneorders.online}"
EMAIL="${EMAIL:-ndumygums@gmail.com}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/faxbridge}"
NGINX_AVAILABLE="/etc/nginx/sites-available"
NGINX_ENABLED="/etc/nginx/sites-enabled"
COMPOSE_FILE="docker-compose.prod.yml"
PROJECT="faxbridge-prod"

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
UPDATE_ONLY=false
[ "${1:-}" = "--update" ] && UPDATE_ONLY=true

red='\033[0;31m'; green='\033[0;32m'; yellow='\033[1;33m'; nc='\033[0m'
info() { echo -e "${green}[INFO]${nc} $1"; }
warn() { echo -e "${yellow}[WARN]${nc} $1"; }
err()  { echo -e "${red}[ERROR]${nc} $1"; exit 1; }

[ "$(id -u)" -ne 0 ] && err "Run as root: sudo $0"
cd "$REPO_ROOT"
[ -f "Dockerfile" ] || err "Run from the repo root (Dockerfile not found)."
[ -f "$COMPOSE_FILE" ] || err "$COMPOSE_FILE not found."

# -----------------------------------------------------------------------------
# .env: created on first run with generated secrets; existing values are never overwritten.
# -----------------------------------------------------------------------------
get_env_value() {
    grep -E "^${1}=" .env | tail -n 1 | cut -d= -f2- || true
}

set_env_default() {
    local key="$1" value="$2"
    if ! grep -qE "^${key}=" .env; then
        echo "${key}=${value}" >> .env
        info "Added ${key} to .env"
    fi
}

ensure_env() {
    if [ ! -f .env ]; then
        info "Creating .env with generated secrets..."
        : > .env
    fi
    chmod 600 .env
    command -v openssl >/dev/null || { apt-get update -qq && apt-get install -y openssl; }
    set_env_default POSTGRES_PASSWORD "$(openssl rand -hex 24)"
    set_env_default RECEIVER_SECRET "$(openssl rand -hex 32)"
    set_env_default SEED_PASSWORD "$(openssl rand -hex 12)"
    set_env_default APP_PORT "4600"
    set_env_default RECEIVER_PORT "4601"
    set_env_default DELIVERY_PROVIDER "http-receiver"
    for key in POSTGRES_PASSWORD RECEIVER_SECRET SEED_PASSWORD; do
        [ -n "$(get_env_value "$key")" ] || err "$key is empty in .env"
    done
    case "$(get_env_value DELIVERY_PROVIDER)" in
        http-receiver|simulated) ;;
        *) err "DELIVERY_PROVIDER must be http-receiver or simulated." ;;
    esac
}

# -----------------------------------------------------------------------------
# Prerequisites (installed only when missing)
# -----------------------------------------------------------------------------
install_prerequisites() {
    export DEBIAN_FRONTEND=noninteractive
    local need_update=true
    apt_once() { if $need_update; then apt-get update -qq; need_update=false; fi; }

    command -v curl >/dev/null || { apt_once; apt-get install -y curl; }
    if ! command -v docker >/dev/null; then
        apt_once; apt-get install -y docker.io
        systemctl enable --now docker
        info "Docker installed."
    fi
    if ! docker compose version >/dev/null 2>&1 && ! command -v docker-compose >/dev/null; then
        apt_once; apt-get install -y docker-compose-v2 || apt-get install -y docker-compose
        info "Docker Compose installed."
    fi
    if ! command -v nginx >/dev/null; then
        apt_once; apt-get install -y nginx
        systemctl enable --now nginx
        info "Nginx installed."
    fi
    if ! command -v certbot >/dev/null; then
        apt_once; apt-get install -y certbot python3-certbot-nginx
        info "Certbot installed."
    fi
}

detect_compose() {
    if docker compose version >/dev/null 2>&1; then
        COMPOSE_CMD="docker compose"
    elif command -v docker-compose >/dev/null; then
        COMPOSE_CMD="docker-compose"
    else
        err "Docker Compose is not installed."
    fi
}
compose() { $COMPOSE_CMD -p "$PROJECT" -f "$COMPOSE_FILE" "$@"; }

# -----------------------------------------------------------------------------
# Port safety: refuse to collide with anything already listening on this host
# -----------------------------------------------------------------------------
ours_publishes_port() {
    docker ps --filter "label=com.docker.compose.project=${PROJECT}" --format '{{.Ports}}' 2>/dev/null | grep -q ":${1}->"
}

check_port_free() {
    local name="$1" port="$2"
    if ss -ltnH "( sport = :${port} )" 2>/dev/null | grep -q . && ! ours_publishes_port "$port"; then
        err "Port ${port} (${name}) is already in use by another service. Set a free port in .env (APP_PORT / RECEIVER_PORT) and re-run."
    fi
}

# -----------------------------------------------------------------------------
# Backups (only when the database container is already running)
# -----------------------------------------------------------------------------
backup_database() {
    if ! compose ps --status running --services 2>/dev/null | grep -qx postgres; then
        info "No running database yet; skipping backup."
        return
    fi
    mkdir -p "$BACKUP_DIR"
    chmod 700 "$BACKUP_DIR"
    local file="$BACKUP_DIR/faxbridge-$(date +%Y%m%d-%H%M%S).sql.gz"
    info "Backing up PostgreSQL to $file ..."
    if ! compose exec -T postgres pg_dump -U faxbridge -d faxbridge | gzip > "$file"; then
        rm -f "$file"
        err "Database backup failed; aborting before any change."
    fi
    # Keep the 14 most recent backups.
    ls -1t "$BACKUP_DIR"/faxbridge-*.sql.gz 2>/dev/null | tail -n +15 | xargs -r rm -f
}

wait_for_health() {
    local port; port="$(get_env_value APP_PORT)"
    info "Waiting for the app to become healthy..."
    for i in $(seq 1 40); do
        if curl -fsS --max-time 5 "http://127.0.0.1:${port}/api/health" >/dev/null 2>&1; then
            info "App is healthy on 127.0.0.1:${port}."
            return
        fi
        sleep 3
    done
    compose logs --tail 40 app || true
    err "App did not become healthy. Logs above. Nothing else on this server was touched."
}

# -----------------------------------------------------------------------------
# Nginx: one new site file for this domain only
# -----------------------------------------------------------------------------
configure_nginx() {
    local conf="$NGINX_AVAILABLE/$DOMAIN" created=false port
    port="$(get_env_value APP_PORT)"
    mkdir -p "$NGINX_AVAILABLE" "$NGINX_ENABLED"

    if [ -f "$conf" ]; then
        info "Keeping existing Nginx config for $DOMAIN."
    else
        cat > "$conf" <<'NGINX'
server {
    listen 80;
    listen [::]:80;
    server_name __DOMAIN__;

    client_max_body_size 12m;

    location / {
        proxy_pass http://127.0.0.1:__PORT__;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        # Overwrite (do not append): the app trusts this header for per-client rate limiting.
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 60s;
    }
}
NGINX
        sed -i "s/__DOMAIN__/$DOMAIN/g; s/__PORT__/$port/g" "$conf"
        created=true
        info "Wrote Nginx config for $DOMAIN."
    fi
    ln -sf "$conf" "$NGINX_ENABLED/$DOMAIN"

    if ! nginx -t; then
        if [ "$created" = true ]; then
            rm -f "$NGINX_ENABLED/$DOMAIN" "$conf"
            warn "Removed the new $DOMAIN site so existing sites keep working."
        fi
        err "nginx -t failed. Other sites were not reloaded."
    fi
    systemctl reload nginx
}

setup_ssl() {
    systemctl enable certbot.timer 2>/dev/null || true
    systemctl start certbot.timer 2>/dev/null || true

    if [ -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ]; then
        info "Certificate for $DOMAIN already exists."
        return
    fi

    local server_ip dns_ip
    server_ip="$(curl -4fsS --max-time 10 https://api.ipify.org 2>/dev/null || true)"
    dns_ip="$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk 'NR==1{print $1}' || true)"
    if [ "${FORCE_SSL:-false}" != "true" ]; then
        if [ -z "$dns_ip" ]; then
            warn "$DOMAIN does not resolve yet. Add an A record pointing to ${server_ip:-the IP of this server}, then re-run this script. Skipping SSL."
            return
        fi
        if [ -n "$server_ip" ] && [ "$dns_ip" != "$server_ip" ]; then
            warn "$DOMAIN resolves to $dns_ip but this server is $server_ip. Fix DNS and re-run (or FORCE_SSL=true if behind a proxy). Skipping SSL."
            return
        fi
    fi

    certbot --nginx -d "$DOMAIN" \
        --email "$EMAIL" --agree-tos --no-eff-email --non-interactive \
        --redirect --hsts || warn "Certbot failed for $DOMAIN. The site works over HTTP; fix the cause and re-run."
}

verify_public_health() {
    local scheme=http
    [ -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ] && scheme=https
    if curl -fsS --max-time 20 "${scheme}://$DOMAIN/api/health" >/dev/null; then
        info "Public health verified: ${scheme}://$DOMAIN/api/health"
    else
        warn "Could not verify ${scheme}://$DOMAIN/api/health from this host. Check DNS, TLS and Nginx."
    fi
}

# -----------------------------------------------------------------------------
# Run
# -----------------------------------------------------------------------------
if [ "$UPDATE_ONLY" = true ] && [ "${FAXBRIDGE_DEPLOY_REEXEC:-false}" != "true" ]; then
    info "Pulling the latest code, then re-running the updated script."
    git pull --ff-only
    export FAXBRIDGE_DEPLOY_REEXEC=true
    exec "$REPO_ROOT/deploy.sh" --update
fi

ensure_env
[ "$UPDATE_ONLY" = true ] || install_prerequisites
detect_compose
check_port_free "app" "$(get_env_value APP_PORT)"
check_port_free "receiver" "$(get_env_value RECEIVER_PORT)"

backup_database
info "Building the image..."
compose build
info "Starting the faxbridge-prod stack (other containers are not touched)..."
compose up -d
wait_for_health

if [ "$UPDATE_ONLY" != true ]; then
    info "Seeding demo accounts (idempotent)..."
    compose exec -T app node --import tsx server/src/seed.ts
fi

configure_nginx
setup_ssl
verify_public_health

scheme=http
[ -f "/etc/letsencrypt/live/$DOMAIN/fullchain.pem" ] && scheme=https
echo ""
echo -e "${green}Deploy complete.${nc}"
echo "  Site:      ${scheme}://$DOMAIN"
echo "  Verify:    ${scheme}://$DOMAIN/verify/<code from a delivered document>"
echo "  Delivery:  $(get_env_value DELIVERY_PROVIDER)"
echo ""
echo "  Demo logins (password is in .env as SEED_PASSWORD):"
echo "    sender@demo.test   approver@demo.test   admin@demo.test"
echo "    password: $(get_env_value SEED_PASSWORD)"
echo ""
echo "  'Busy line' demo:  docker compose -p $PROJECT -f $COMPOSE_FILE stop receiver"
echo "                     docker compose -p $PROJECT -f $COMPOSE_FILE start receiver"
echo "  Receiver status page (host only): http://127.0.0.1:$(get_env_value RECEIVER_PORT)  (ssh -L 4601:127.0.0.1:$(get_env_value RECEIVER_PORT) ...)"
echo "  Logs:      docker compose -p $PROJECT -f $COMPOSE_FILE logs -f app"
echo "  Update:    sudo $0 --update"
echo ""
