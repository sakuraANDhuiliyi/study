# Local compatibility image; upstream runtime and compiler versions remain pinned.
FROM judge0/judge0:1.13.1
USER root
COPY patch-image.rb config-guard.rb healthcheck.rb server-bootstrap.sh worker-bootstrap.sh judge0.conf.example /study/
RUN ruby /study/patch-image.rb && chmod 644 /study/*
USER judge0
