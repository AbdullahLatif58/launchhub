# LaunchHub authentication architecture

## Ownership

`extension/src/auth/state-machine.js` is the shared auth state vocabulary, transition graph, and default observation policy. The backend imports that module and is the authority that accepts, persists, and returns authentication transitions on each run. Run state is stored in the existing run snapshot, so this change needs no Prisma schema migration.

`server/platforms/auth/platform-adapters.mjs` builds the platform configuration from the registered recording: trusted origin, login entry point, provider support, protected ready target, and the shared observation policy. These are inputs to one lifecycle, not per-platform orchestration.

The extension owns browser-local work: owned platform and auth tabs, page/provider observation, user interaction, identity checks when the platform exposes an identity, and protected-target verification. It does not send third-party cookies, passwords, OAuth tokens, or session data to the backend. Auth state requests contain a run ID, transition ID, finite state, a small reason/provider enum, and (only on success) a configured protected target.

## Lifecycle

`AUTH_INITIALIZING → AUTH_CHECKING_SESSION → AUTH_ALREADY_AUTHENTICATED | AUTH_REQUIRED → AUTH_LOGIN_STARTED → AUTH_PROVIDER_DETECTED → AUTH_WAITING_FOR_ACCOUNT | AUTH_WAITING_FOR_CONSENT | AUTH_WAITING_FOR_VERIFICATION | AUTH_WAITING_FOR_REDIRECT → AUTH_VERIFYING_SESSION → AUTH_SUCCESS`.

The same state endpoint supports `AUTH_TIMEOUT`, `AUTH_CANCELLED`, and `AUTH_FAILED`. A timeout or failed attempt may return to session checking after an explicit resume; cancellation ends the run. Duplicate transition IDs are idempotent. Success requires an exact configured protected target observed by the extension; redirect URL, popup closure, and Google page disappearance are not success evidence.

Google account, consent, password, CAPTCHA, and MFA controls remain user actions. The extension classifies the screen and reports the waiting state, then watches owned tabs and the configured platform target. On a verified return, it clears auth waiting/error state and the existing runner advances the recorded auth cursor once. Form operations are blocked from dispatch until the run has `AUTH_SUCCESS`.

Legacy recordings can still contain login-entry steps or several `op: auth` markers. The runner routes them through the same state machine and protects the first form operation with the shared auth gate; it does not execute Google account/consent locators as ordinary form actions. New recording integrations should create one logical auth block and must not record Google account selection, consent, transient URLs, or callback parameters.

## Adding a platform

Add only the platform-specific selectors, trusted origins, and protected session indicators to its recording/auth configuration. Do not add another login polling loop, account-selection executor, callback handler, or platform-specific auth state. Validate the protected target in the backend state endpoint and add a regression fixture for that platform to the shared lifecycle tests.

## Recovery and observability

The backend run snapshot is the source of truth for the current auth state. The extension checkpoint stores only that state plus owned tab IDs needed to reconnect after a service-worker restart. Auth logs contain finite states and non-secret reason/provider categories. They must never contain credentials, cookies, tokens, or the configured account email. Auth waits use the shared bounded policy and stop on verified return, cancellation, or timeout.

## Verification boundary

Automated worker tests use a simulated Chrome/CDP transport and local backend. They do not prove a live provider or third-party platform works. Report live-browser results separately and never mark a platform verified based only on a build or simulated DOM.
