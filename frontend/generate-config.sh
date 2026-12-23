#!/bin/sh
# Used by the Render static-site build: writes config.js from the API_BASE_URL env var.
set -e
URL="${API_BASE_URL:-http://localhost:8000}"
URL="${URL%/}"
printf 'window.SPACE_ESCAPE_CONFIG = { API_BASE_URL: "%s" };\n' "$URL" > config.js
echo "config.js written with API_BASE_URL=$URL"
