# Encrypted database recovery

The deployed VPS uses the local encrypted repository and recovery procedure in [Production database recovery](../../docs/production-backup.md).

The central service uses PostgreSQL 17. The optional object-storage configuration uses the archive Compose overlay, a private S3-compatible repository, continuous WAL archiving with a five-minute segment switch, and a daily encrypted backup. Keep a second copy of the repository encryption password with the designated recovery operator. The ordinary logical dump in `infrastructure/backup.sh` is also available for per-database recovery. [pgBackRest PostgreSQL user guide](https://pgbackrest.org/user-guide.html)

Copy `pgbackrest.conf.example` to `.runtime-secrets/pgbackrest.conf` in the application root. Set the bucket, endpoint, region, restricted credentials and encryption password. On the VPS, make the file readable only by the container's PostgreSQL operating-system user. Verify the uid/gid with the image before setting permissions. On a new VPS, use the overlay from the first deployment.

```sh
docker compose -f compose.yaml -f infrastructure/compose.archive.yaml up -d --build postgres
docker compose exec -T -u postgres postgres pgbackrest --stanza=nyp stanza-create
docker compose exec -T -u postgres postgres pgbackrest --stanza=nyp check
docker compose exec -T -u postgres postgres pgbackrest --stanza=nyp --type=full backup
docker compose exec -T -u postgres postgres pgbackrest --stanza=nyp info
docker compose -f compose.yaml -f infrastructure/compose.archive.yaml up -d --build
```

Run a full backup every Sunday and differential backups on the other six days, at 02:00 local time. Schedule `pgbackrest --stanza=nyp check` every ten minutes. Page both named event staff on a failure or a missing scheduled job. Use the same Compose project name and working directory for the timer jobs. These crontab lines assume the checkout lives in /srv/nyp.

```cron
0 2 * * 0 cd /srv/nyp && docker compose exec -T -u postgres postgres pgbackrest --stanza=nyp --type=full backup
0 2 * * 1-6 cd /srv/nyp && docker compose exec -T -u postgres postgres pgbackrest --stanza=nyp --type=diff backup
*/10 * * * * cd /srv/nyp && docker compose exec -T -u postgres postgres pgbackrest --stanza=nyp check
```

Before selling, restore the offsite repository into an empty, isolated data volume and network. Supply the same trusted config and use `pgbackrest --stanza=nyp --type=time --target="YYYY-MM-DD HH:MM:SS+TZ" --target-action=promote restore` as the database operating-system user. Start PostgreSQL on the restored volume, with archive_mode disabled while validating. Compare paid transactions, eligible entries, recovered claims, highest replicated journal sequence, and the signed draw proof against separately archived evidence. Record the last recovered transaction time and elapsed recovery time. Finance must reconcile provider transactions after the chosen recovery point before reopening orders.

The local rehearsal creates its own encrypted repository and scratch volumes, runs real PostgreSQL, takes a base backup, writes more transactions, and restores to a named point. Run from the repository root.

```sh
docker build -f infrastructure/postgres/Dockerfile -t ssbs-nyp-postgres:17-archive infrastructure/postgres
sh scripts/rehearse-recovery.sh
NYP_S3_REHEARSAL=1 sh scripts/rehearse-recovery.sh
```

The fixture’s recovered rows must be 1 and 2, with row 3 absent. The production recovery targets are at most 15 minutes of data loss and 2 hours to restore the VPS. The offsite account, object-store transport, production volume size and VPS availability affect those results.
