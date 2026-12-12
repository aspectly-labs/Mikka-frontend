# Security policy

Report issues affecting main through [GitHub private vulnerability reporting](https://github.com/aspectly-labs/Mikka-frontend/security/advisories/new). If reporting is unavailable, ask the organization owners for a private channel. Include the affected revision, affected surface and impact. Keep sensitive details, credentials, customer data and reproduction material out of public issues and CI logs.

Browser code may consume only the published browser contract through the shared client. Keep service credentials, registry access and deployment configuration outside the browser and build output. Use isolated test accounts and databases for integration work.

Review source, transitive dependencies, license terms and notices before adopting code. The build checks the installed license groups and pinned dependencies. High and critical advisories fail the audit. Review lower severities, newly introduced packages and registry changes individually. Preserve upstream notices when redistributing source and bundles. See [the administrator checklist](CONTRIBUTING.md#ci-and-repository-administration) for platform controls.
