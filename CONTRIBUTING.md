# Contributing to CodeDock

Start with the [setup guide](README.md) and use a focused branch. Keep interface copy in Swiss Standard German. Describe the problem, include the smallest reproducible example and list the checks you ran. For interface changes, include a screenshot with synthetic content.

## Verify from the repository root

```powershell
npm ci
npx playwright install chromium webkit
npm run lint
npm test
npm run build
npm run test:e2e
```

The test server needs port 14188. Keep the personal server on its usual port. For format changes, verify byte-for-byte round trips with independent fixtures, including whitespace and leading zeroes. Exercise offline reloads. Do not commit customer cards, tickets, Wi-Fi credentials or backup exports. Review generated third-party notices after dependency changes.

Before submitting, inspect `git diff --cached` and the commit email. Keep secrets and local settings outside Git. See [private reporting](SECURITY.md) for sensitive issues.
