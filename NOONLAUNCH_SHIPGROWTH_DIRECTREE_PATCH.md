# Targeted late submission fixes

Base: launchhub-v2.1.0-shipgrowth-noonlaunch.zip. No changes to the source recordings. Existing data and historical recipe revisions are retained. Only NoonLaunch and ShipGrowth recipes are migrated; Directree's 11 original commands are retained, with a runtime-only selector recovery and longer wait at step 9. Other platform recipes are unchanged.

## NoonLaunch
- Authentication checks the account session rather than the publicly visible Submit product link. The runner can select the supplied exact email and perform the verified basic Google Continue action. Passwords, security challenges, expanded permissions and ambiguous account/site matches remain manual. First-time Google sign-in preference is exposed on its dashboard form.
- After sign-in, navigate to the supplied /submit page, rather than depending on link text.
- Require a valid website URL, name, 10–70 character tagline, description of at most 600 characters, and a logo. Existing recorded category clicks are retained. Optional screenshot and social-handle inputs are not added to this recipe.
- The original step 22 filled the same XPath with "free" even when the first form had not advanced. The new action waits for a distinct launch screen and selects a uniquely identified Free control. Remaining launch-screen clicks are guarded. The actual second-screen layout and final receipt have not been supplied, so these selectors require live confirmation.

## ShipGrowth
- Re-acquire the authenticated session and the exact Analyze My Website control (prefer the recorded XPath if it still matches the button's label). Click once, wait up to 120 seconds for the generated free queue, and only then continue.
- At step 17 choose the first enabled option with unused capacity in the site's queue order (0/3, 1/3, 2/3); full/disabled options are excluded. For labels with an explicit year, past dates are excluded and dates sorted. Yearless dates use the site's enabled state rather than a fabricated year. Do not close an already open menu. Verify the chosen date against the dropdown's actual text. The free Submit action remains guarded; paid packages are excluded.

## Directree
- Preserve all 11 steps, including the original XPath at step 9. Allow up to 120 seconds to locate it. If the exact target is missing, only a uniquely matched Claim listing/Claim tool label is accepted as a recovery. This label is inferred; the actual failed screen was not supplied. Do not skip the step or repeat the submission to find it. Existing verification requirements remain manual.

## Testing and installation
173 automated regression/targeted tests passed, 0 failed. Extension dist was rebuilt. No authenticated live end-to-end submissions, real-browser fixture run, or production Next.js build were performed for this patch. Start new NoonLaunch/ShipGrowth submissions after checking for any existing listing. For Directree, retry step 9 on the existing site tab only if the run state is still available and no uncertain action was sent. Back up and import existing workspace data when extracting to a new directory. Node >=22.16.0. npm install; npm run db:migrate; npm run dev. Reload the unpacked extension/dist folder.
