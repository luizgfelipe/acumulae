# Backup do Postgres para o Cloudflare R2. Mesma versão do Postgres do compose, para o pg_dump ser compatível.
FROM postgres:16-alpine
RUN apk add --no-cache rclone gnupg ca-certificates
COPY backup.sh /usr/local/bin/backup
RUN chmod +x /usr/local/bin/backup
USER postgres
ENV GNUPGHOME=/tmp/gnupg \
    RCLONE_CONFIG=/tmp/rclone.conf
ENTRYPOINT ["backup"]
CMD ["run"]
