#!/bin/bash
set -euo pipefail
ruby /study/config-guard.rb
exec /api/scripts/server
