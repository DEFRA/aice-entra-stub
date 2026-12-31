#!/bin/bash
set -euo pipefail

# S3 buckets

# The clients file: each client's ID, CDP service, redirect URIs and users
# (CLIENTS_S3_BUCKET, by its default name). Seeded with the hub's UI, so the
# stub starts with a client; edit seed/clients.json and restart floci, or
# copy a new file over it, to change them.
aws s3 mb s3://aice-entra-stub-clients --endpoint-url=http://localhost:4566 || true
aws s3 cp /etc/floci/seed/clients.json s3://aice-entra-stub-clients/clients.json --endpoint-url=http://localhost:4566
