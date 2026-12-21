# Security Summary

**Reviewed Files**: 11  
**Issues Resolved**: 3

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Native File Path Confinement | `.github/workflows/build-apk.yml` (`OutlookMailerPlugin.java`) | 124 | Accepted any `file:` URI from the bridge and exposed it through `FileProvider` without checking that the path stayed inside the app's private cache or files directories. | Medium | Fixed | Added null-path checks and canonical path validation requiring target files to reside strictly inside `getCacheDir()` or `getFilesDir()` and exist as regular files before sharing. |
| Drive Sync Input Validation | `src/mdSuiteEngine.ts` | 5738 | Assumed `entry.base64` was always a valid string and passed `entry.nombre` directly into `File` creation without normalizing path separators. | Low | Fixed | Added strict type/non-empty validation for `entry.base64` and stripped directory separators (`/` and `\`) from synced filenames. |
| Native Null-Reference Guard | `.github/workflows/build-apk.yml` (`ExpressSearchActivity.java`) | 1098, 1154 | Dereferenced `res.item.code` and `currentResult.item.code` when building the share subject without an explicit null guard on the result item. | Low | Fixed | Added explicit `res != null && res.item != null` and `currentResult != null && currentResult.item != null` checks prior to reading `item.code`. |

*(Additional reliability, performance, and cleanliness improvements applied during review: fixed swapped `plainBody`/`subject` arguments in `openOutlookCompose` (`src/shareDocument.ts:1421,1440`), memoized inventory search indexes in `src/mdSuiteEngine.ts` and the standalone offline public HTML, added thread-safe in-memory inventory caching in `ExpressInventoryHelper.java`, debounced home-screen widget sync on typing in `ExpressSearchActivity.java`, and removed the unused `src/localDb.ts` module.)*

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| HTML Rendering & Offline Export | `src/mdSuiteEngine.ts` | All dynamic client, document, and inventory strings are escaped via `esc()`, and embedded JSON in the standalone public HTML escapes `<` as `\u003c` to block script injection. |
| User PIN Storage | `src/mdSuiteEngine.ts` | Custom user PINs are salted with `crypto.getRandomValues` and derived with 100,000-iteration PBKDF2-SHA256 via `crypto.subtle`. |
| Drive Sync Requests | `src/mdSuiteEngine.ts` | Tokens are URI-encoded with `encodeURIComponent`, fetched over HTTPS with `cache: 'no-store'`, and guarded by a 35-second `AbortController` timeout. |
| Dependencies | `package.json`, `bun.lock` | `bun audit` confirmed 0 runtime dependency vulnerabilities (4 moderate advisories exist strictly in offline Vite PWA build tooling: `vite-plugin-pwa` > `workbox-build` > `glob` / `minimatch`). |

---

## PoC Verification

### 1. Native File Path Confinement in Outlook Bridge

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing File Path Confinement |
| Impact | Medium |
| Affected File | `.github/workflows/build-apk.yml:124` (`OutlookMailerPlugin.java`) |
| Test Scenario | Bridge call passing `fileUri: "file:///data/data/com.mcl.mdsuite/shared_prefs/../databases/secret.db"` or `file:///etc/hosts` |

#### How It Was Fixed
The plugin now parses the URI path safely, resolves canonical paths for the target file, `getContext().getCacheDir()`, and `getContext().getFilesDir()`, and only generates a `FileProvider` URI if the canonical target starts with the canonical cache or files directory prefix and is a regular file.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `openOutlook` receives `fileUri = "file:///data/data/com.mcl.mdsuite/shared_prefs/../databases/secret.db"` | Input enters attachment handler |
| 2 | `Uri.parse(fileUri).getPath()` is resolved via `f.getCanonicalPath()` to `/data/data/com.mcl.mdsuite/databases/secret.db` | Traversal segments normalized |
| 3 | `inAllowedDir` checks prefix against `canonicalCache + File.separator` and `canonicalFiles + File.separator` | Evaluates to `false`; attachment block skipped |
| 4 | `FileProvider.getUriForFile` is never invoked for paths outside allowed directories | **Handled Safely** |

#### Conclusion
**Fix Verified** - Canonical directory confinement blocks parent-directory traversal and prevents files outside the app's cache/files directories from being exposed to external mail apps.

---

### 2. Malformed Drive Sync Entry Handling

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unvalidated External Payload Field |
| Impact | Low |
| Affected File | `src/mdSuiteEngine.ts:5738` |
| Test Scenario | Sync response returning `{ base64: 12345, nombre: "../../malicious.xlsx" }` |

#### How It Was Fixed
Added a strict `typeof entry.base64 !== 'string' || !entry.base64.trim()` guard before decoding, and normalized `entry.nombre` by replacing `/` and `\` characters with `_`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `syncFromDrive()` iterates `DRIVE_FILE_MAP` over parsed response payload | Entry evaluated at line 5738 |
| 2 | `typeof entry.base64 !== 'string'` rejects non-string or empty payloads | Malformed `base64` skipped immediately |
| 3 | Valid entries pass `safeName = String(...).replace(/[\\/]+/g, '_')` into `base64ToFile` | Path separators stripped before `File` creation |

#### Conclusion
**Fix Verified** - Non-string payloads are skipped cleanly and synced filenames cannot introduce path separators.
