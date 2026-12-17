# v1.5.0 source coverage update

- Active: six sites, nine attempts, 375 original recorded commands. Three historical attempts with 79 commands remain archived. Total across active and archived: 454.
- `findasaas-dec15-full-paste.uiv.txt` archives the supplied mixed recording. `findasaas-dec15.uiv.txt` retains the final FindASaaS attempt, with all 39 executable commands in order. The earlier FindASaaS attempt and the intervening AI Pulse recording are not appended to this run.
- Steps 3–4 retain the account chooser and Google Continue commands. Runtime sign-in is scoped to the requested account email and intended website. Continue is conditional on the first-time choice and verified basic identity sharing; ordinary security checks are not skipped.
- Steps 14–16 resolve the category control and exact recorded option suffixes 1 and 3. Steps 18–26 retain the three focus/fill/Add sequences with distinct client values. The runner verifies the selected category chips and added tag values before saving. No new category choice is invented.
- Step 33 is the first save; steps 34–39 preserve the SEO expansion, two SEO fills and final save. The runner requires visible validation rejection before proceeding to the later save, rather than repeating an uncertain submission.
- Original sources and previous site recipes remain intact. Existing user values migrate where targets and types match. All 39 source actions remain in the run, even when an action is already satisfied or requires conditional authentication. Explicit manual skips are logged separately.

# v1.4.0 source coverage update

- Active catalog: six websites, nine attempts, 371 original recorded actions. Previous two Directree attempts (44 commands) remain archived, so 415 recorded commands are retained across active and archived attempts.
- `dec15-original.uiv.txt` preserves the full December 15 source. `directree-dec15.uiv.txt` is the exact final 11-line Directree sequence; all eleven compile in order (including the Google auth action). Previous Directree source files remain unchanged.
- AI Pulse: original 25 commands preserved. Runtime metadata explicitly maps steps 15–16 to the chosen checkbox states, steps 17–18 to the numeric price field, and steps 19–20 to the feature input shown in the screenshot. Step 20 adds the requested feature loop using Enter and verifies each added item. This is an augmentation, not a claim that the original recording contained feature values or Enter. Steps 21–25 remain in order. Receipt checks distinguish email verification from publication.
- The other four site recordings are unchanged. Live third-party acceptance is not verified.

---

# v1.2.0 addition - six websites, ten attempts, 404 site commands

The earlier sections below document the original NXGN Tools/TinyLaunch and Directree/AlternativeTo sources (344 actions). **This release additionally contains `new-sites.uiv.txt`, 60 commands imported from the user's own recording:** 35 for FindASaaS and 25 for AI Pulse. Its unedited full supplied surrounding context is retained as `new-sites-original-full.uiv.txt`; that file is archival and not imported a second time.

| Website | Attempts | Site commands |
| --- | ---: | ---: |
| NXGN Tools | 2 | 109 |
| TinyLaunch | 3 | 105 |
| Directree | 2 | 44 |
| AlternativeTo | 1 | 86 |
| FindASaaS | 1 | 35 |
| AI Pulse | 1 | 25 |
| **Total** | **10** | **404** |

AlternativeTo's next action after **51 completed of 86** is **step 52**, the React Select `react-select-tags-option-0` click. The v1.2.0 runner attempts to reopen *only the corresponding recorded tag dropdown* before reattempting the exact option; it neither guesses an option nor silently skips a step. Live operation remains unverified.

A client repeats up to ten product-specific feature inputs only where the operator maps an actually recorded consecutive input-fill and Add-click pair. This inserts actions into the run snapshot; the original source is untouched. FindASaaS/AI Pulse have not supplied a key-features Add pair. The AI Pulse screenshot's email-verification message is a pending result, not publication. FindASaaS has a last-tab switch; selecting a different unrelated tab is prohibited.

---

# Included recording: source and replay coverage

This package includes the original UI.Vision JavaScript source in `recordings/source.uiv.txt`. The server compiles that source into ordered steps and generated input fields. The Chrome runner executes those compiled steps; it does not substitute a hardcoded NXGN or TinyLaunch wizard.

In **v1.1**, the operator manages recordings through the backend command line. Clients supply **text and real files** for a chosen recording. Dropdown selections, checkbox/radio states and other recorded clicks stay in the recorded sequence with their original per-step choices.

## Original file

- Source: the supplied NXGN Tools and TinyLaunch recording.
- UTF-8 file size: **17,698 bytes**.
- Source lines: **261**; the last line has no trailing newline.
- SHA-256: `f95bb2389af7a56ce79d798ce0d62e201fc69b654e7f20e517725c825fd5e700`.
- Original source is stored separately from its normalized form, compiled steps, user data, selector corrections and run history.

The checksum applies to the raw file above. A Markdown-escaped copy pasted into the importer has a different original checksum, while equivalent normalized commands can compile to the same sequence.

## What the recording contains

The pasted source contains repeated attempts. Each attempt is available separately so that one Run does not create several submissions by replaying every retry.

| Attempt | Original source lines | Retained steps | Client text/file inputs |
| --- | --- | ---: | ---: |
| NXGN Tools, attempt 1 | 48–105 | 58 | 9 |
| NXGN Tools, attempt 2 | 106–156 | 51 | 9 |
| TinyLaunch, attempt 1 | 157–189 | 33 | 6 |
| TinyLaunch, attempt 2 | 190–226 | 37 | 6 |
| TinyLaunch, attempt 3 | 227–261 | 35 | 6 |
| **Total** | | **214** | |

NXGN attempt 2 is the last captured NXGN attempt. TinyLaunch attempt 3 is the last captured TinyLaunch attempt. Selecting either runs that attempt's saved sequence, with the data supplied for that recording. The other attempts remain available, and the complete original source remains preserved.

### Line accounting

Every source line has an audit disposition:

| Source content | Lines |
| --- | ---: |
| Site commands retained as steps | 214 |
| Recognized Ui.Vision starter-demo statements | 11 |
| Comments | 32 |
| Blank lines | 4 |
| **Total** | **261** |

The starter demo opens `ui.vision`, reads its title/headings and hovers a heading. These eleven statements are preserved and marked **demo**; they are not part of either site's submission flow. The importer recognizes this exact sample sequence. An arbitrary expression inserted into it is reported as unsupported, not hidden as a demo.

### Retained site operations

| Compiled operation | Count | Treatment |
| --- | ---: | --- |
| Navigation | 33 | Repeated `goto` calls remain in order. |
| Ordinary clicks | 130 | Recorded targets and order remain intact. |
| Authentication steps | 7 | Original Google account-selection/consent clicks remain visible; the user completes authentication on the site. |
| Field fills | 32 | Text uses the client's run value; recorded terms and tier choices keep their original values. |
| Native-select operations | 2 | Each step keeps its recorded `Paid` option; no client dropdown input is generated. |
| File uploads | 10 | The run supplies real server-stored file bytes. |
| **Total** | **214** | |

## Authentication exception

Original lines **55, 56, 113, 114, 165, 198 and 235** use Google's `yDmH0d` account-selection/consent selectors. They are stored as explicit authentication steps with the original target and original action.

The runner does not select the second Google account simply because a recording contains `li[2]`. The user signs in on the opened website. The runner resumes after the following recorded site target is available. The run history distinguishes a step handled by the authenticated session from an automatically clicked control.

Other recorded clicks that open the site's sign-in UI are retained. The compiler annotates the contiguous sign-in entry clicks immediately before the Google steps, keeping their original targets and source lines. It does not classify **Submit Product**, **Submit a tool** or **Launch tool** as sign-in entry steps.

An already signed-in session can have a different header or menu from the recorded session. Existing-session handling requires the run's explicit already-signed-in option, no active Google or verification page, and the exact recorded post-authentication target to be visible. A handled entry/authentication step remains in the run log. Otherwise, an absent recorded control is reported at its source line; the runner does not invent a replacement click.

## How data replacement works

Recorded text fills, targeted text entry and uploads reference generated client fields. The server saves a snapshot of that run's input values. The sample product names, URLs and placeholder descriptions from the recording remain examples in the source; they are not silently reused as new users' data.

Native selections, explicit check/uncheck operations and recognized checkbox/radio fills use **their original values at each step**. In the supplied source, this includes NXGN's `Paid` selection, TinyLaunch's `terms = on` and `tier = free`, and all seven AlternativeTo selection commands. These choices generate no client fields. Subsequent recorded clicks remain intact, including clicks that change a state set earlier.

Repeated fills of the same target in an attempt share the corresponding field. For example, TinyLaunch attempt 1 fills the same description textarea at lines 181 and 185. Both lines remain, and both receive the value entered for that textarea.

Fields identified by explicit IDs or names can have useful labels such as Website URL, Name, Tagline, Logo and Screenshots. NXGN's positional XPath selectors do not contain the visible form labels. Its nine client inputs are therefore named **Field 1, Field 2, Field 3 and Field 5 through Field 10**. The operator can inspect and rename them using their original targets and examples. Field slot 4 remains reserved for the fixed recorded selection, so the other saved field IDs retain their existing meanings.

The source proves that NXGN Fields 5, 6 and 7 are textareas and Field 8 is an input. It does **not** prove their current visible meanings. This package does not claim that they are descriptions, features, founder names or FAQs without corresponding page evidence.

The two recorded `selectOption(..., 'Paid')` values, at lines **69 and 127**, appear on NXGN's form select and remain fixed. The source does not establish that this is a payment action or a launch fee. Button positions such as `article[2]` also contain no plan names or prices. They remain the recorded clicks; current plan meanings cannot be deduced from positions alone.

## Concrete gaps in the supplied source

### TinyLaunch category

TinyLaunch's recording clicks `id=categoryId` at lines **182, 183, 213, 214, 251 and 253**. It contains no selection command or selected category value. Opening a dropdown does not establish which option the user chose.

Those clicks are retained, and the importer reports this gap. An additional valid category-selection recording is needed to automate that missing choice faithfully. It would be inaccurate to say that the supplied source already includes it.

### Files

`C:\fakepath\...jpg` is a recorded placeholder, not the image content. The ZIP includes the recording, not the user's original logo or screenshots. Choose real files in the generated form. The server stores their bytes and the runner assigns those files to the recorded inputs.

### Positional targets and state

Several selectors use generated IDs such as `base-ui-_R_rdiunnb_`, absolute `/html/body/...` paths, button numbers and list-item numbers. Their recorded meaning is tied to the captured page state. Changed layouts, different selected options, an existing listing or a different signed-in state can invalidate them.

The original checkbox, label and radio clicks also remain in order. A later recorded click can alter a value that an earlier fill set. The importer does not silently collapse those interactions into a guessed final state.

### Publication evidence

NXGN attempt 2 includes a **View your launch** click at line 155 and another header-link click at line 156. The source contains no captured resulting URL or assertion proving the listing was published. TinyLaunch likewise contains submit/configuration clicks without a recorded success assertion.

Finishing the sequence is reported as **completed**. **Verified** requires a configured success check that the browser actually observes. This document does not claim a successful live submission to either site.

## Import support and validation

The importer handles the literal UI.Vision operations used in this source, along with supported literal navigation, clicks, fills, type, select, check/uncheck, hover, waits, log and simple command aliases. It normalizes the supplied chat-format artifacts, including Markdown URL wrappers, escaped template delimiters, HTML indentation and extra fakepath slashes.

It is not a general JavaScript VM. Variables containing arbitrary expressions, custom loops, OCR/image-search commands and desktop/XModule actions require explicit support; otherwise import stops with a source-line error. Unsupported executable lines cannot disappear into a partially successful import.

Automated compiler and server tests check full source accounting, exact command order, equivalent normalization, text/file data binding, preservation of per-step choices and multiselect arrays, uploaded asset references, distinct attempt identities, separation of data between recordings and blocking of partial imports. Compiler tests also cover authentication-entry annotations without removing original steps. Run the project tests with `npm test`.

**Complete capture of the supplied source means every line and recorded operation is accounted for. It does not mean that every line is automatically clicked, missing selections have been invented, or live-site publication has been verified.**

## Additional supplied source: Directree and AlternativeTo

The later pasted tail is included separately, exactly as saved, in `recordings/additional-sites.uiv.txt`. Its escaped colons/dots, XPath stars and trailing Markdown backslashes remain in the original. A normalized copy is used for compilation.

- UTF-8 file size: **7,650 bytes**.
- Source lines: **130 command lines**, followed by a trailing newline; the line audit therefore has **131 entries**, including the final blank line.
- SHA-256: `5655eb8e770df11eba088de1dbe80aba5a3d29680934f79319d4f10e3ed52765`.
- Supported commands: **130**, with no unsupported lines.

| Attempt | Additional-file lines | Retained steps | Client text/file inputs |
| --- | --- | ---: | ---: |
| Directree, attempt 1 | 1–24 | 24 | 1 |
| Directree, attempt 2 | 25–44 | 20 | 1 |
| AlternativeTo, attempt 1 | 45–130 | 86 | 7 |
| **Additional total** | | **130** | |

Together, the two source files provide **four sites, eight recorded attempts and 344 retained steps**. The original NXGN/TinyLaunch checksum and accounting above are unchanged.

### Directree boundaries and input

Directree attempt 1 finishes with a recorded **Dashboard** link click at line 24. Line 25 starts another visit to `/submit`, followed by eleven recorded navigations to that URL and another URL fill. The importer splits this explicit return-to-dashboard/new-form sequence into a second attempt. It does not split ordinary navigation between pages of a multipage form.

Both Directree attempts ask for the tool URL. In attempt 1, the recorded fills at lines 17 and 19 share one data binding; both receive the URL supplied for that run. Attempt 2 has its own URL binding at line 38. This avoids replaying two product-submission attempts as one chosen flow.

The Google chooser at line 14 is an explicit manual-authentication step. Other button targets and their order remain recorded. Positional button targets do not establish current plan names, pricing or whether the site accepted a submission.

### AlternativeTo inputs and exact clicks

AlternativeTo generates **seven** client inputs: Name, Website URL, Tagline, Description, a social-link URL, an icon file and a screenshot file. License Cost and the additional native select are fixed recorded choices. Their former field slots, `f005` and `f006`, are reserved rather than reused for unrelated client data; the social URL and file fields keep `f007`, `f008` and `f009`.

The recording changes `licenseCost` five times and changes the same additional select twice. Every selection command keeps its **own** recorded value, even when the target is repeated:

| Additional-file line | Recorded select | Value retained for that step |
| --- | --- | --- |
| 79 | `id=licenseCost` | `Free` |
| 82 | `id=licenseCost` | `Freemium` |
| 86 | `id=licenseCost` | `Free for personal use` |
| 89 | `id=licenseCost` | `Commercial` |
| 93 | `id=licenseCost` | `Free` |
| 113 | Additional native select | `Facebook` |
| 117 | Same additional native select | `LinkedIn` |

These are captured choices, not proof of the current site's full list of options. No client value replaces or collapses this sequence.

Tag, platform and creator selections were recorded as positional clicks such as `react-select-platforms-option-2`. These remain exact clicks. The source does not record those options' visible labels, so their meanings are not invented. The social-link fill specifically targets `id=socialLinks.10.url`; a different form state may not contain that generated input.

### The reported AlternativeTo failure at 39/86

The progress count represents **39 completed steps**. The next operation is **step 40 of 86**, mapped to **line 84** of `additional-sites.uiv.txt`:

```javascript
uiv.page.click('xpath=//*[@id="mainContent"]/div[2]/div[2]/form/div[2]/div/fieldset/div[8]/div');
```

The original recording reaches this positional wrapper after selecting `Free` at line 79 and `Freemium` at line 82. The v1.0 data-binding implementation reused one client field for every selection on `id=licenseCost`. Substituting that one value at all five occurrences changed the recorded sequence. **v1.1 fixes that demonstrated binding defect** by preserving each literal choice above; the original click at line 84 remains unchanged.

It is an **inference**, not a verified live diagnosis, that the changed pricing-selection state caused the wrapper targeted at line 84 to be absent. The supplied progress screenshot alone does not establish the live DOM or prove that pricing state was the only cause. The compiler checks establish the line mapping and corrected choice sequence. They do not establish that the authenticated AlternativeTo submission now completes on the live site. An absent or changed target still needs observed page evidence before an operator corrects it.

### Recorded tab switches

Additional-file lines **119 and 120** contain:

```javascript
uiv.run('selectWindow', 'tab=1');
uiv.run('selectWindow', 'tab=0');
```

They compile to explicit `switchTab` operations with `tabIndex: 1` and `tabIndex: 0`. They remain at their recorded positions and generate no form fields. Slot 0 is the run's starting tab; subsequent slots belong to tabs opened by that run. Unrelated existing Chrome tabs are not substituted for a missing slot. If the preceding website interactions do not open the recorded second tab, the switch reports that missing tab at its source line.

The last supplied AlternativeTo operation clicks `id=search-alternative` at line 130. The recording contains no subsequent search value, resulting listing URL or success assertion. Replaying its final click does not establish publication. A configured, observed success check is still required for a verified result.
