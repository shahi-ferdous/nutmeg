// Order of this list is the order readers should follow: it drives the sidebar and the prev/next links.
export interface DocPage { href: string; title: string; blurb: string }
export interface DocGroup { name: string; pages: DocPage[] }
export const docGroups: DocGroup[] = [
  { name: "Get ready", pages: [
    { href: "/docs/requirements/", title: "System requirements", blurb: "What your server needs." },
  ]},
  { name: "Install", pages: [
    { href: "/docs/install/", title: "Download and install", blurb: "Get Nutmeg running with Docker in about ten minutes." },
    { href: "/docs/proxy/", title: "Behind your web server", blurb: "CloudPanel, nginx, Cloudflare and protecting /admin." },
    { href: "/docs/first-account/", title: "Create your account", blurb: "Sign up and make your first workspace." },
  ]},
  { name: "Set up", pages: [
    { href: "/docs/operator/", title: "Operator panel", blurb: "Grant yourself /admin access." },
    { href: "/docs/storage/", title: "File storage", blurb: "This server's disk or an S3 bucket." },
    { href: "/docs/email/", title: "Email and sign-in", blurb: "SMTP, Google and GitHub." },
    { href: "/docs/configuration/", title: "Configuration reference", blurb: "Every environment variable." },
  ]},
  { name: "Run it", pages: [
    { href: "/docs/backups/", title: "Backups and restore", blurb: "Database backups from the panel, plus what else to copy." },
    { href: "/docs/updating/", title: "Updating", blurb: "Move to a new version safely." },
    { href: "/docs/troubleshooting/", title: "Troubleshooting", blurb: "Fixes for common problems." },
  ]},
  { name: "Use it", pages: [
    { href: "/docs/express/", title: "Express entry and import", blurb: "Create many tasks fast from screenshots, notes or a spreadsheet." },
    { href: "/docs/mcp/", title: "Connect AI tools (MCP)", blurb: "Let Claude and others create tasks." },
  ]},
  { name: "Other", pages: [
    { href: "/docs/manual/", title: "Manual install (no Docker)", blurb: "Run Node and Postgres yourself." },
    { href: "/docs/uninstall/", title: "Uninstall", blurb: "Remove Nutmeg and its data." },
  ]},
];
export const docPages: DocPage[] = docGroups.flatMap((g) => g.pages);
