# MetaOntoOS Tencent deployment

Approved in chat on 2026-10-16: PR checks; deploy the exact successful main CI revision; verify the live revision and persistence; retain the previous application for rollback; inventory and back up the old MetaPlatform before a separate cleanup decision.

Use the existing Beijing Lighthouse instance, without buying resources. Install a dedicated `/srv/metaontoos` runtime, independent PostgreSQL/Auth containers and persistent volumes, loopback NestJS API and personal dsh gateway, and an HTTPS reverse proxy. Keep runtime secrets and account data outside GitHub and release directories. The existing database-role and application authorization rules remain mandatory. Public origin configuration must preserve host/origin checking. An internal loopback-only proxy serves the recognition callback.

GitHub receives one restricted deploy key. Its SSH forced command accepts only an exact revision bundle, status, or rollback. Bundles contain git-tracked files only and reject links/path traversal. A server lock serializes releases; backups precede migration; health and database checks precede a successful receipt. Application rollback never restores the database silently. PR jobs never receive deploy secrets. Deployment requires current main and successful CI for that exact SHA.

Old MetaPlatform services and data remain until inventory, recoverable backups, and a concrete cleanup decision. New deployment never executes global Docker pruning or removes a data volume. Administrator password initialization is performed by the user in the secure login form.
