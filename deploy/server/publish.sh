#!/usr/bin/env bash
# Runs ON THE SERVER, installed in /root/deploy-wosch/na-mesa/, outside the repository, so a merge cannot replace it.
# It is the only command the GitHub key can run. It always publishes main; changes here need a new install by hand.
set -euo pipefail
PROJECT=/root/projects/na-mesa
BASE=/root/deploy-wosch/na-mesa
exec 9>"$BASE/lock"
flock -w 1200 9 || { echo "Another deploy is still running."; exit 1; }

export GIT_SSH_COMMAND="ssh -i $BASE/github_read -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$BASE/known_hosts_github"
cd "$BASE/repo"
git fetch --quiet origin main
git checkout --quiet --force --detach origin/main
git clean -fdxq
echo "Publishing $(git log -1 --format='%h %s')"

healthy() {
  for _ in $(seq 1 45); do
    curl -fsS -m 3 -o /dev/null http://127.0.0.1:5210/ 2>/dev/null && return 0
    sleep 2
  done
  return 1
}

compose() { docker compose --env-file "$PROJECT/.env" -f "$PROJECT/deploy/docker-compose.yml" "$@"; }

# Database copy before every deploy; the last 10 are kept.
mkdir -p "$BASE/backups"
copy="$BASE/backups/auto-$(date +%Y%m%d-%H%M%S).sql.gz"
(umask 077; compose exec -T db pg_dump -U na_mesa na_mesa </dev/null | gzip > "$copy")
gzip -t "$copy"
find "$BASE/backups" -name 'auto-*.sql.gz' | sort -r | tail -n +11 | xargs -r rm --

rsync -a --delete --exclude .git --exclude .github --exclude '.env*' --exclude /uploads --exclude /node_modules --exclude /dist --exclude /acesso-publicado.txt ./ "$PROJECT/"
docker tag na-mesa-app:latest na-mesa-app:previous
compose build </dev/null
compose up -d </dev/null
if healthy; then
  docker image prune -f >/dev/null
  echo "Published."
  exit 0
fi
echo "The new version did not answer. Restoring the previous one."
compose logs app --tail 15 </dev/null | cut -c1-200
docker tag na-mesa-app:previous na-mesa-app:latest
compose up -d --no-build </dev/null
healthy && echo "Previous version restored. The database stays as it is." || echo "WARNING: the previous version did not answer either."
exit 1
