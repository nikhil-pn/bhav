# Vendored dependencies

Copied in (no git submodules), trimmed to the files the build uses. Licenses kept.

| Library | Version | Source | Kept |
|---|---|---|---|
| OpenZeppelin Contracts | v5.4.0 (`c64a1edb67b6e3f4a15cca8909c9482ad33a02b0`) | `forge install --no-git OpenZeppelin/openzeppelin-contracts@v5.4.0` | the 23 files `forge build` compiles + `LICENSE` (MIT) |
| forge-std | v1.10.0 | `forge install --no-git foundry-rs/forge-std@v1.10.0` | `src/` + `LICENSE-MIT`, `LICENSE-APACHE` (tests only) |

To refresh: delete the folder, run the `forge install --no-git ...` line from `contracts/`, build, and trim
again to the sources listed in `out/build-info/*.json`.
