#!/bin/bash
set -euo pipefail
ruby /study/config-guard.rb
source /api/scripts/load-config
# Register the real version queue without creating a submission or faking a worker.
# An empty/new Redis instance must expose zero capacity until the workers register themselves.
rails runner 'q=ENV.fetch("JUDGE0_VERSION"); abort "Unsupported Judge0 queue" unless q == "1.13.1"; Resque.redis.sadd(:queues, q)'
exec /api/scripts/workers
