#!/usr/bin/env bash
# Backup do banco e das fotos. Guarda 14 dias.
# Agende no servidor (crontab -e):  15 4 * * * /caminho/na-mesa/deploy/backup.sh /caminho/backups
set -euo pipefail
raiz="$(cd "$(dirname "$0")/.." && pwd)"
destino="${1:?Informe a pasta de backup}"
# Lê só o que precisa. O .env não é um script: valores com espaço ou < > quebrariam aqui.
ler() { [ -f "$raiz/.env" ] && sed -n "s/^$1=//p" "$raiz/.env" | tail -1 | sed -e 's/^"\(.*\)"$/\1/' || true; }
DATABASE_URL="${DATABASE_URL:-$(ler DATABASE_URL)}"
PASTA_FOTOS="${PASTA_FOTOS:-$(ler PASTA_FOTOS)}"
umask 077
mkdir -p "$destino"
quando="$(date +%Y%m%d-%H%M%S)"
pg_dump --format=custom --no-owner --file="$destino/banco-$quando.dump.parcial" "${DATABASE_URL:-postgres://localhost/na_mesa}"
# Só vira backup de verdade se o arquivo puder ser lido de volta.
pg_restore --list "$destino/banco-$quando.dump.parcial" > /dev/null
mv "$destino/banco-$quando.dump.parcial" "$destino/banco-$quando.dump"
fotos="${PASTA_FOTOS:-$raiz/uploads}"
tar -czf "$destino/fotos-$quando.tar.gz" -C "$fotos" .
find "$destino" -maxdepth 1 -type f \( -name 'banco-*.dump' -o -name 'fotos-*.tar.gz' \) -mtime +14 -delete
echo "Backup pronto: $destino/banco-$quando.dump"
