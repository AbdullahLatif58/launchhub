# LaunchHub v2.1 recording coverage

Each named file contains the exact commands supplied for that website, in order. The original eight mixed and historical source files are preserved byte-for-byte in `archive/`. Those original files remain the historical seed sources for backward compatibility; existing database recipes and their IDs are not recreated just because a file was reorganized.

| Named file | Active attempts | Commands |
| --- | ---: | ---: |
| `nxgntools.uiv.txt` | 2 | 109 |
| `tinylaunch.uiv.txt` | 3 | 105 |
| `alternativeto.uiv.txt` | 1 | 86 |
| `directree.uiv.txt` | 1 | 11 |
| `findasaas.uiv.txt` | 1 | 39 |
| `aipulse.uiv.txt` | 1 | 25 |
| `curateclick.uiv.txt` | 1 | 25 |
| Total | 10 | 400 |

The original three archived attempts (79 commands) remain saved. CurateClick is the only new recording. FindASaaS uses all 39 original commands; the session gate and dashboard locator are execution annotations, not new source lines. AI Pulse retains all 25 original commands; checkbox state/feature handling uses the existing mapped operations.

To update a site, edit its named file in VS Code, then use `npm run operator -- import recordings/SITENAME.uiv.txt --name "Site name"`. Review the imported attempt and archive only the superseded one. For single target corrections use `npm run operator -- target RECIPE_ID STEP_ID "id=new-selector"`. The executable server recipe is in `data/store.json`, not hot-reloaded from text. The known exact-shape AI Pulse, FindASaaS and CurateClick mappings are applied to matching imports; changed recording shapes may require field mapping review. Never store passwords or tokens in a recording.

See `archive/COVERAGE-v2.0.md` for historical source accounting and `../TEST_REPORT.md` for test limits.
