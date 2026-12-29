# Releasing

Pushing a version tag publishes to npm through `.github/workflows/publish.yml`. It tests and packs first, then waits for approval in the `npm` environment. No npm token is stored anywhere.

1. Add a `## <new version>` section at the top of `CHANGELOG.md` and commit it with your changes. Don't push yet.
2. Run `npm version <new version>`. This updates the version everywhere, records the browser script's fingerprint, commits and tags.
3. Run `npm test`.
4. Push the commit and the tag: `git push --follow-tags`.
5. On GitHub, open Actions, then Publish. When the tests have passed, choose Review deployments and approve `npm`.
6. Check with `npm view @middevondigital/mdd-analytics version`.

A published version can't be changed. If something is wrong, release a new one, and warn people off the bad one with `npm deprecate @middevondigital/mdd-analytics@<version> "<reason>"`.

## When a test says the browser script changed

Browsers keep each version of the script for up to a year, so a changed script needs a new version number. Follow the steps above. Don't edit `tests/browser-script.json` by hand.

This can also happen without a source change, when `esbuild` is updated. It still needs a new version.

## The trust between npm and GitHub

npm accepts releases only from the repository `pteal79/mdd-analytics`, the workflow file `publish.yml` and the environment `npm`. If any of those is renamed, change the trusted publisher on npm to match.
