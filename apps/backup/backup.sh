#!/bin/sh
# Backup do Postgres para o Cloudflare R2 (ou outro armazenamento compatível com S3).
#
#   backup run                      agenda: um backup a cada BACKUP_INTERVAL_HOURS (padrão do container)
#   backup now                      faz um backup agora
#   backup list                     lista os backups guardados
#   backup restore <arquivo> --yes  restaura um backup no banco (apaga o que estiver lá)
#
# O dump (pg_dump, formato custom) é cifrado com a BACKUP_PASSPHRASE antes de sair da máquina e vai
# direto para o R2, sem passar pelo disco. Sem as variáveis do R2 o container fica parado, sem erro.
set -eu
set -o pipefail

INTERVAL_HOURS="${BACKUP_INTERVAL_HOURS:-12}"
# Deslocamento em relação à meia-noite UTC. 6 com intervalo de 12 = 06:00 e 18:00 UTC (03:00 e 15:00 em Brasília).
OFFSET_HOURS="${BACKUP_OFFSET_HOURS:-6}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-30}"
PREFIX="${BACKUP_PREFIX:-acumulae}"
RETRIES=3
RETRY_WAIT_SECONDS=900
PASSFILE=/tmp/.backup-passphrase

log() {
  echo "[backup] $(date -u +%Y-%m-%dT%H:%M:%SZ) $*"
}

# Devolve as variáveis obrigatórias que estão vazias.
missing_vars() {
  missing=""
  for name in R2_ENDPOINT R2_BUCKET R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY BACKUP_PASSPHRASE; do
    eval "value=\${$name:-}"
    [ -n "$value" ] || missing="$missing $name"
  done
  echo "$missing"
}

configure() {
  export RCLONE_CONFIG_R2_TYPE=s3
  export RCLONE_CONFIG_R2_PROVIDER="${R2_PROVIDER:-Cloudflare}"
  export RCLONE_CONFIG_R2_ENDPOINT="$R2_ENDPOINT"
  export RCLONE_CONFIG_R2_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID"
  export RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY"
  export RCLONE_CONFIG_R2_REGION=auto
  # O token do R2 só enxerga o próprio bucket: não tentar criar nem conferir o bucket.
  export RCLONE_CONFIG_R2_NO_CHECK_BUCKET=true
  REMOTE="r2:$R2_BUCKET/$PREFIX"
  : > "$RCLONE_CONFIG"
  mkdir -p "$GNUPGHOME"
  chmod 700 "$GNUPGHOME"
  (umask 077 && printf '%s' "$BACKUP_PASSPHRASE" > "$PASSFILE")
}

encrypt() {
  gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-file "$PASSFILE" \
    --symmetric --cipher-algo AES256 --compress-algo none --output -
}

decrypt() {
  gpg --batch --quiet --pinentry-mode loopback --passphrase-file "$PASSFILE" --decrypt
}

# Apaga os backups mais antigos que KEEP_DAYS. Falha aqui não invalida o backup que acabou de subir.
prune() {
  if rclone delete "$REMOTE" --include "acumulae-*.dump.gpg" --min-age "${KEEP_DAYS}d" --use-server-modtime; then
    log "backups com mais de $KEEP_DAYS dias apagados"
  else
    log "AVISO: não consegui apagar os backups antigos"
  fi
}

backup_now() {
  file="acumulae-$(date -u +%Y%m%dT%H%M%SZ).dump.gpg"
  log "iniciando $file"
  if pg_dump --format=custom --no-owner --no-privileges | encrypt | rclone rcat "$REMOTE/$file"; then
    size="$(rclone lsf --format s "$REMOTE/$file" 2>/dev/null || true)"
    if [ "${size:-0}" -gt 0 ] 2>/dev/null; then
      log "ok: $file ($size bytes)"
      prune
      # Aviso de "ainda estou vivo" para um monitor externo: se parar de chegar, o monitor alerta.
      if [ -n "${BACKUP_PING_URL:-}" ]; then
        wget -q -T 15 -O /dev/null "$BACKUP_PING_URL" || log "AVISO: não consegui avisar o monitor"
      fi
      return 0
    fi
    log "ERRO: $file não apareceu no armazenamento depois do envio"
    return 1
  fi
  log "ERRO: falha ao gerar ou enviar $file"
  # Um envio interrompido pode deixar um arquivo pela metade.
  rclone deletefile "$REMOTE/$file" 2>/dev/null || true
  return 1
}

backup_with_retries() {
  attempt=1
  while ! backup_now; do
    if [ "$attempt" -ge "$RETRIES" ]; then
      log "ERRO: backup falhou $RETRIES vezes; próxima tentativa só no horário seguinte"
      return 1
    fi
    attempt=$((attempt + 1))
    log "nova tentativa ($attempt de $RETRIES) em $((RETRY_WAIT_SECONDS / 60)) min"
    sleep "$RETRY_WAIT_SECONDS"
  done
}

run() {
  missing="$(missing_vars)"
  if [ -n "$missing" ]; then
    log "backup desativado: faltam as variáveis$missing"
    # Fica parado em vez de sair, para o container não reiniciar em laço.
    while :; do sleep 86400; done
  fi
  configure
  period=$((INTERVAL_HOURS * 3600))
  offset=$((OFFSET_HOURS * 3600))
  log "um backup a cada $INTERVAL_HOURS h em $REMOTE, guardados por $KEEP_DAYS dias"
  while :; do
    now=$(date +%s)
    next=$(((now - offset) / period * period + offset + period))
    log "próximo backup: $(date -u -d "@$next" +%Y-%m-%dT%H:%M:%SZ)"
    sleep $((next - now))
    backup_with_retries || true
  done
}

require_config() {
  missing="$(missing_vars)"
  if [ -n "$missing" ]; then
    log "ERRO: faltam as variáveis$missing"
    exit 1
  fi
  configure
}

restore() {
  file="${1:-}"
  confirm="${2:-}"
  if [ -z "$file" ] || [ "$confirm" != "--yes" ]; then
    echo "uso: backup restore <arquivo> --yes"
    echo "Apaga o conteúdo atual do banco \"$PGDATABASE\" em $PGHOST e põe o backup no lugar."
    echo "Pare a API antes. Veja os arquivos com: backup list"
    exit 1
  fi
  log "restaurando $file no banco $PGDATABASE em $PGHOST"
  # Tudo numa transação: se falhar no meio, o banco fica como estava.
  rclone cat "$REMOTE/$file" | decrypt |
    pg_restore --clean --if-exists --no-owner --no-privileges --single-transaction --exit-on-error --dbname "$PGDATABASE"
  log "ok: $file restaurado"
}

case "${1:-run}" in
  run) run ;;
  now)
    require_config
    backup_now
    ;;
  list)
    require_config
    rclone lsf --format tsp --separator '  ' "$REMOTE" --include "acumulae-*.dump.gpg" | sort
    ;;
  restore)
    require_config
    restore "${2:-}" "${3:-}"
    ;;
  *)
    echo "uso: backup [run|now|list|restore <arquivo> --yes]"
    exit 1
    ;;
esac
