#!/bin/sh
# Certbot deploy-hook on the Linux venue node. Caddy reads the stable symlink paths.
set -eu
case " ${RENEWED_DOMAINS:-} " in
  *" venue.ssbs.app "*) ;;
  *) exit 0 ;;
esac
: "${RENEWED_LINEAGE:?Certbot supplies the renewed certificate directory}"
set -- "$RENEWED_LINEAGE/fullchain.pem" "$RENEWED_LINEAGE/privkey.pem"
openssl x509 -checkend 86400 -noout -in "$1" >/dev/null
openssl verify -partial_chain -trusted "$1" -verify_hostname venue.ssbs.app "$1" >/dev/null
cert_key=$(openssl x509 -pubkey -noout -in "$1")
private_key=$(openssl pkey -pubout -in "$2")
[ "$cert_key" = "$private_key" ] || exit 1
base=/etc/nyp/venue-tls
install -d -m 0750 -g caddy "$base"
version=$(mktemp -d "$base/issued.XXXXXXXX")
chgrp caddy "$version"
chmod 0750 "$version"
install -m 0640 -g caddy "$1" "$version/fullchain.pem"
install -m 0640 -g caddy "$2" "$version/privkey.pem"
ln -s "$version" "$version.link"
mv -Tf "$version.link" "$base/current"
systemctl reload-or-restart caddy
