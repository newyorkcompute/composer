# Releasing Composer

Composer looks for a newer version when it starts, every 4 hours, and when the Mac wakes. It downloads one in the background, then shows an **Update** button at the top right. If a still newer version comes out before someone presses it, Composer downloads that one too, so they update only once. After an update, a line at the bottom of the left sidebar opens a small card that says what is new. The line goes once someone opened it, or after three days. The card stays in the profile menu and under **Help → What’s New in Composer**. If macOS runs Composer from Downloads or the .dmg, where an app can't update itself, the button offers to move it to Applications first. **Composer → Check for Updates…** looks right away.

## Make a release

1. Raise `version` in `apps/desktop/package.json`, write what that card says in `apps/desktop/src/renderer/lib/whats-new.ts`, run `RECORD_APP_REQUESTS=1 npx vitest run --config packages/credits-tests/vitest.config.ts released`, and merge it all in a pull request. The new file holds what this version sends to our server, so that a test can check that later servers still accept it.
2. Tag that commit on `main` with the same number and push the tag: `git tag v0.2.0 && git push origin v0.2.0`.
3. The **Desktop** workflow tests it, builds and signs it, and makes a draft release with [these notes](release-notes.md). Only collaborators see a draft.
4. Write what is new at the top of the notes. Their download link works once the release is published, so take the `.dmg` from the draft's files and go through the [release checklist](release-checklist.md).
5. Publish it. From then on, every copy of Composer updates to it, and the website offers its `.dmg`, on the home page and the account page. Add a line about it to `apps/web/lib/latest-updates.ts` in a pull request, and take the oldest one out: the home page lists the last three versions.
6. Open the version before it, press **Update**, and check that the new one starts and still has your API keys. A draft can't be tested this way, because Composer only sees published releases.

To take a release back, delete it or mark it as a prerelease. Copies that already have it stay on it, and those that downloaded it still install it when they quit. So fix the problem in a higher version.

## The certificate

macOS only lets an app update itself if both versions have the same signature. Ours comes from a certificate that we made, so it costs nothing, but Apple doesn't know it. That is why people have to allow Composer once in System Settings.

Whoever has the certificate can publish an update that every copy accepts, so it is only in the repository's secrets and in one backup. The maintainer sets it up once, on a Mac with the [GitHub CLI](https://cli.github.com):

```bash
apps/desktop/scripts/make-update-certificate.sh ~/composer-update-certificate
base64 -i ~/composer-update-certificate/certificate.p12 | gh secret set COMPOSER_UPDATE_CERTIFICATE
gh secret set COMPOSER_UPDATE_CERTIFICATE_PASSWORD < ~/composer-update-certificate/password.txt
```

Then put both files in a password manager and delete the folder. If they are lost, a new certificate works for new downloads, but everyone who has Composer has to download it again by hand.

`node apps/desktop/scripts/update-test/run.mjs <new folder>` shows on a Mac that updates work, and that one with another signature is refused. It uses a small stand-in app.

## Moving to an Apple certificate

With an Apple Developer account, Composer can be notarized and opens without the detour through System Settings. Copies signed with our own certificate would refuse the first version signed with Apple's, so one more version has to come before it, signed with ours, whose designated requirement names both certificates. A copy that never opened while that version was the latest can't update itself any more, so its **Update** button downloads the new `.dmg` instead. The `named-certificate` case of the update test does this. API keys can then move back to Electron's `safeStorage`, as `apps/desktop/src/main/mac-key-storage.ts` explains.
