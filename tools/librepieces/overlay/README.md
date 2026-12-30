<p align="center">
  <img src=".github/librepieces/icon.svg" alt="LibrePieces" width="120" height="120" />
</p>

<h1 align="center">LibrePieces</h1>

<p align="center">
  Open source workflow automation, MIT code only.<br />
  An <b>unofficial community fork</b> of <a href="https://github.com/activepieces/activepieces">Activepieces</a>.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="MIT" /></a>
  <a href="UPSTREAM"><img src="https://img.shields.io/badge/tracks-upstream%20releases-7C3AED" alt="Tracks upstream releases" /></a>
</p>

> [!IMPORTANT]
> LibrePieces is not affiliated with, endorsed by, or supported by Activepieces Inc.
> "Activepieces" is a name of Activepieces Inc., used here only to say where this code comes from.
> This is a non-commercial community project: there is no paid plan, hosted service or support contract.
> For the official product, go to [activepieces.com](https://www.activepieces.com).

## What it is

Activepieces is MIT licensed, except for two directories that hold its Enterprise code
(`packages/ee/` and `packages/server/api/src/app/ee`). LibrePieces is the rest of it:

- **Upstream MIT code**, taken from each Activepieces release by a script, never edited by hand.
- **No Enterprise code, ever.** Both Enterprise directories are removed, and so is everything that only
  existed to serve them. Nothing removed is copied or rewritten from its source.
- **No upstream git history.** This repository starts from a clean snapshot, so no Enterprise code
  sits in its history either. Each upstream release lands as one commit.
- **A thin compatibility layer** (`packages/server/api/src/app/mit`) that answers the calls the MIT core made
  into Enterprise code, with Community Edition behaviour.
- **Private by default.** Product telemetry is off, and nothing is sent to Activepieces services
  unless a feature needs it to work (the pieces catalog, community templates). Each such call can be turned off.

It runs as the Community Edition (`AP_EDITION=ce`). Features beyond that are planned as separate plugins, in
[librepieces-plugins](https://github.com/librepieces/librepieces-plugins), behind a plugin API of their own.
Billing and payments are out of scope.

## How it stays current

A weekly workflow ([`librepieces-sync.yml`](.github/workflows/librepieces-sync.yml)) checks for a new
Activepieces release. When there is one it rebuilds the tree from that release with the scripts in
[`tools/librepieces`](tools/librepieces) and opens a pull request with the upstream changelog.

- [`UPSTREAM`](UPSTREAM) records the upstream commit this tree was built from.
- The sync stops if the upstream `LICENSE` changes, and flags new license files, license fields
  or license wording for review before anything is merged.
- A second weekly run tries upstream `main` and opens an issue if the scripts would break on the next release.

## Running it

Development setup is the same as upstream, see [CONTRIBUTING.md](CONTRIBUTING.md) and the
[Activepieces docs](https://www.activepieces.com/docs). Notes that differ for this fork, including running
on Windows, are in [`packages/server/api/src/app/librepieces/README.md`](packages/server/api/src/app/librepieces/README.md).

Prebuilt images are not published yet.

## Contributing

Changes to the compatibility layer, the sync scripts and this fork's own files are welcome here.
Changes to upstream code belong upstream, in [activepieces/activepieces](https://github.com/activepieces/activepieces):
they reach this fork with the next release. Please do not send code from the Enterprise directories, or code
derived from it.

## License

MIT, see [LICENSE](LICENSE). The upstream license file is kept as it is. The Enterprise directories
it mentions do not exist in this repository. The Activepieces Inc. copyright stays on the code that comes from Activepieces.
