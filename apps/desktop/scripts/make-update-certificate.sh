#!/bin/bash
# Makes the certificate that signs Composer's Mac downloads. macOS doesn't know it, so it doesn't
# replace notarization, but Composer installs an update only if this same certificate signed it.
#
# Usage: make-update-certificate.sh <new folder>
# Writes certificate.p12 and password.txt there. Anyone who has both can publish an update that
# every copy of Composer accepts, and without them nobody can.
set -euo pipefail

folder="${1:?Usage: make-update-certificate.sh <new folder>}"
umask 077
mkdir "$folder"
openssl=/usr/bin/openssl

cat > "$folder/certificate.conf" <<'CONF'
[req]
distinguished_name = name
x509_extensions = extensions
prompt = no
[name]
CN = Composer Updates
[extensions]
basicConstraints = critical, CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
CONF

"$openssl" rand -hex 24 | tr -d '\n' > "$folder/password.txt"
"$openssl" req -x509 -newkey rsa:2048 -nodes -sha256 -days 7300 -config "$folder/certificate.conf" \
  -keyout "$folder/key.pem" -out "$folder/certificate.pem" 2>/dev/null
"$openssl" pkcs12 -export -inkey "$folder/key.pem" -in "$folder/certificate.pem" -name "Composer Updates" \
  -out "$folder/certificate.p12" -passout "file:$folder/password.txt"
rm "$folder/key.pem" "$folder/certificate.conf" "$folder/certificate.pem"
