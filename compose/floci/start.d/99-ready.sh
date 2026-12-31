#!/bin/bash
# Runs last: the healthcheck waits for this file, so the stub starts only once
# the clients file is in the bucket.
echo READY > /tmp/READY
