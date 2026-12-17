#!/bin/sh
# Apply pending database migrations, then start the API.
set -e
if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "Applying database migrations..."
  ./node_modules/.bin/prisma migrate deploy --schema prisma/schema.prisma
fi
exec "$@"
