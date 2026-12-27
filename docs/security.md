# Security review and limits

The dashboard and GitHub Action evaluate supplied observations. They do not hold a wallet key or submit a payout. The queue contracts in this repository are bounded Testnet and local-host examples. They have not received an independent security audit.

The [24 December candidate review](security-2026-12-24.md) records the current dependency results and fixes. The candidate pins Axios 1.23.0, bounds opened-file reads and rejects self-recipients and overflowing liabilities when constructing a queue. These changes have local regression coverage. The existing Testnet recordings are retained.

## Checks made on 21–22 December 2026

- `npm audit` found no published advisories in the locked JavaScript dependencies, including development dependencies.
- Both Cargo lockfiles were compared with the OSV database. The separate Stellar example now pins `serde_json` 1.0.157, fixing RUSTSEC-2026-0649, RUSTSEC-2026-0650 and RUSTSEC-2026-0659. The local host now resolves `curve25519-dalek` to 4.1.3 throughout. The contract source is unchanged. The [upstream source and local lockfile distinction](../third_party/stellar/README.md) is recorded with checksums.
- Imported JSON rejects invalid UTF-8 and repeated fields, including escaped field names. Rows and attempt counts must be written as integers. This prevents numeric rounding from changing the result. Error messages omit the input contents.
- The optional Horizon reader accepts only the Testnet root and transaction paths created by this tool. It limits each reply to 1 MiB, requires UTF-8 and rejects repeated JSON fields. Live reads send only recorded transaction hashes.
- Before packaging the default dashboard, the CLI verifies the saved Horizon data against the signed archive. The browser checks the size and SHA-256 of the report, examples, archive and Horizon file as it loads each one. A changed archive blocks replay and stops live verification before a lookup. These checks assume a trusted application bundle. They cannot prove that a transaction remains on Testnet.
- The packaged site has a Content Security Policy. The standalone HTML permits its hashed application script and the WebAssembly scheduler. The hosted build permits scripts from its own origin. Both limit network requests to their own origin, embedded data and Horizon Testnet. Inline styles remain allowed for the dashboard layout. A browser test confirmed that an extra inline script was blocked while the review and simulation still ran.
- The Action accepts workspace-relative files up to 512 KiB and rejects symbolic links in file and directory names, including links to a different checkout in the same workspace. Its summary and outputs contain only validated numeric results. The CI workflow uses read-only permissions for checks and pins third-party Actions by commit.

## Remaining dependency notices

The 24 December OSV lookup lists the following Rust notices. The WebAssembly runtime dependency trees exclude these packages in the tested configuration. They should be reassessed before changing the Rust toolchain, Soroban SDK or deployment scope.

| Notice | Current use and limit |
| --- | --- |
| RUSTSEC-2026-0387 for `crypto-bigint` 0.5.5 | Soroban SDK 30 pulls it into the local host. The reported timing issue concerns operations on secret integers. The contract WebAssembly build does not include this crate. A fixed version requires a newer major dependency chain. |
| RUSTSEC-2026-0620 for `curve25519-dalek` 4.1.3 | This is a local-host dependency. The affected AVX-512 backend for this version requires nightly Rust. The tested builds use stable Rust, and the contract target is WebAssembly. |
| RUSTSEC-2026-0543 for `chrono` 0.4.45 and 0.4.46 | This is an unmaintained notice. These versions are in the lockfiles and absent from the current normal host dependency tree. |
| RUSTSEC-2024-0436 for `paste` | This is an unmaintained notice for a macro dependency. It is used at build time through the Soroban toolchain. |

The local host and these examples are evidence for a payout review, not a production wallet or an authorization boundary. Before handling real funds, a deploying team would need its own contract audit, key management, access control and live-network verification.
