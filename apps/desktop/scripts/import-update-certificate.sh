#!/bin/bash
# Puts the certificate from make-update-certificate.sh into a new keychain of its own, and prints
# the id that codesign knows it by.
#
# Usage: import-update-certificate.sh <certificate.p12> <password file> <new keychain>
set -euo pipefail

password="$(cat "$2")"
keychain="$3"
security create-keychain -p "$password" "$keychain"
security set-keychain-settings "$keychain" # No timeout, so it can't lock during a long build.
security unlock-keychain -p "$password" "$keychain"
security import "$1" -k "$keychain" -P "$password" -T /usr/bin/codesign >&2
security set-key-partition-list -S apple-tool:,apple: -s -k "$password" "$keychain" >/dev/null
# macOS doesn't trust a certificate of our own, so `find-identity -v` would leave it out.
security find-identity -p codesigning "$keychain" | grep -oE '\b[0-9A-F]{40}\b' | head -1
