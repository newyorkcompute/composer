# Contributing

Bug reports, ideas and pull requests are welcome. Anyone can open a pull request, and a maintainer reviews it and decides whether to merge it.

- **Bugs and ideas:** [open an issue](https://github.com/newyorkcompute/composer/issues/new/choose). The [roadmap](https://github.com/newyorkcompute/composer/issues/196) shows what comes next and what is not planned for now.
- **Fixes:** if you know how to fix a bug, open a pull request, or describe the fix in the issue.
- **Your own version:** Composer is under the [MIT license](LICENSE), so you can fork it and change what you like.

## Making a change

1. [Fork the repository](https://github.com/newyorkcompute/composer/fork), unless you can push to it. Then set it up as in the [README](README.md#run-it-from-the-code), but clone your fork.
2. Work on a branch. Commit messages and pull request titles follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), such as `fix(desktop): keep the selection after undo`.
3. Add a test for anything that could break again.
4. Push. A hook runs the type check, the tests related to your change and a few other checks first.
5. Open a pull request, and add a screenshot or a short video if the change can be seen or heard.

Tests never call paid AI services. If you try a change with your own API keys, the requests cost you money.

[How Composer works](docs/how-composer-works.md) shows the parts of the app and how they fit together. [`AGENTS.md`](AGENTS.md) explains how the code is organized. Each app and package has an `AGENTS.md` of its own with its rules, such as what it may depend on. They are written for AI coding agents, but the rules are the same for people. You may use such agents. Please read and test what they write before you open the pull request.

## License

Your contribution is released under the [MIT license](LICENSE), like the rest of Composer. If you add code, sounds, fonts or models made by others, check that their license allows it, and list them in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
