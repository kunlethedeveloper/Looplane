# X tracking update: superseded

The earlier TwitterAPI.io hourly/cron update has been replaced by the budget-controlled **TwittrAPI on-demand beta**.

Use [AUTOMATIC-TRACKING.md](AUTOMATIC-TRACKING.md) for the current installer, combined database migration, twelve readiness checks, provider setup, deployment and tester enrollment.

The current release has ten API testers, 100 accounts each, five refresh cycles per UTC day and a shared USD 5 monthly accounting cap. It uses `TWITTRAPI_API_KEY` and retires `/api/cron/x-tracking`; do not configure the old hourly importer.

Historical schema and adapter tests are retained to verify upgrades without losing existing content, progress or spending.
