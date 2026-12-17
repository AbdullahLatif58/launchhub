# Four-site patch to LaunchHub 2.1.0

Base: launchhub-v2.1.0-noonlaunch-shipgrowth-directree-fixed.zip.

- Directree: replace the existing ninth execution step with `xpath=/html/body/main/div/div[2]/div[7]/button`, retaining all ten other steps and the historical source. The selector is updated in the server recipe via an idempotent migration, not by overwriting the archived source.
- CurateClick: retain all 26 operations and the existing summary, description, tag normalization, category and pricing mappings. Resolve generated form IDs by field labels with guarded fallbacks; resolve the final confirmation inside a single relevant dialog, never a paid dialog. The precise cause of the newly reported live regression cannot be established from the report alone.
- NoonLaunch: recognize authenticated account/avatar controls; use the Submit product link/button where available and fall back to the protected /submit route. Verify the product form before progressing. Resolve the four text fields separately; preserve previous validation, Google exact-email and consent safeguards, logo and category sequence, and launch-screen guard.
- ShipGrowth: locate the free queue card by its heading and free action, not the paid cards or global header Submit. Re-resolve the enabled final button immediately before clicking once, wait for explicit receipt, and refuse a repeat when a receipt is present. An unrecognized receipt leaves the outcome uncertain rather than claiming success.

Only the four specified active recipes receive a new revision. Existing recipe IDs, saved fields, and history are retained; affected in-flight runs require restart. Other platform recordings and frontend files are unchanged. Shared runner code changes are scoped to the target platforms.

Verification: 177 Node tests passed, zero failures; four local Chromium DOM fixture groups passed. Two pre-existing assertions were updated for the requested Directree selector and retained migration history. The extension was rebuilt. No live authenticated submissions, production Next.js build, or full extension end-to-end session were tested. The fixture HTML is constructed from supplied screenshots/recordings, not copied from live sites. Live selectors and confirmation text may differ.
