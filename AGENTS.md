<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Authentication architecture (persistent project rule)

- Use the shared state graph and policy in `extension/src/auth/state-machine.js`; the backend owns accepted/persisted run auth state, while the extension owns browser-local observation and interaction.
- Platform auth configuration may supply trusted origins, login entry points, provider support, and protected-session indicators. Do not add platform-specific auth orchestration, Google click handlers, callback loops, or polling policies.
- Never dispatch Google account-selection or consent controls. Never bypass password, CAPTCHA, MFA, or other provider challenges. Show the appropriate waiting state and resume only after the extension verifies the configured protected platform target.
- Never infer success from a redirect URL or popup closure. Never run ordinary form operations while configured authentication is pending.
- Auth state API payloads and logs must not contain credentials, cookies, OAuth tokens, or account email addresses. State transitions must be bounded, idempotent, and recoverable after worker restart.
- New platforms must use the shared auth lifecycle and add regression coverage for logged-in, manual provider interaction, callback, and recovery behavior. See `docs/authentication-architecture.md`.
