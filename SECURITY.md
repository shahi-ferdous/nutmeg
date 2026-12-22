# Security policy

Please report vulnerabilities privately through GitHub's
"Report a vulnerability" button on the Security tab of this repository, rather
than in a public issue. Include steps to reproduce and the version affected.

You can expect an acknowledgement within a few days. Only the latest release is
supported with fixes.

Operators: keep `.env` private, never expose Postgres to the internet, and keep
`DATABASE_URL` pointed at the restricted `nutmeg_app` role — row-level security
does not apply to superusers.
