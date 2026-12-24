# Commercial workflow release

The release adds pre-response requirement editing, partial recruitment during deployment, overlapping capacity checks, release of unconfirmed selections, role-level fulfillment, and staff moderation history.

## Release order

1. Match the target and migration history to the approved baseline. Confirm a recoverable database backup, separate Storage coverage and a known rollback deployment.
2. Apply `20261224131115_commercial_workflows.sql`, then `20261224133221_complete_after_released_selection.sql`. Run each atomically. Keep the original six migrations.
3. Confirm account and identity counts, role grants and RLS, the 4 MiB private document limit, and both recorded versions. Deploy the web application after the database checks pass.

Existing users keep their UUIDs and sign-in providers. Deployment status can now be `CANCELLED`. Check legacy clients that parse statuses as enums and clients that still attempt document uploads above 4 MiB.

For a web regression, restore the prior web deployment and retain the compatible schema and records. Earlier builds may lack controls for the new status. Treat a database restore as a separate recovery decision and reconcile any writes after the backup before restoring.
