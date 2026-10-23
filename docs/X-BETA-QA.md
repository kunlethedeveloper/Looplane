# X tracking verification: current release

Use [AUTOMATIC-TRACKING-QA.md](AUTOMATIC-TRACKING-QA.md) for current checks and remaining live QA.

Historical `tests/x-tracking.test.mjs` tests the initial schema and prior provider adapter as migration regression coverage. The production routes now use the new on-demand worker, protected refresh journal and USD 5 cap. The retired cron returns 410 and cannot spend credits.
