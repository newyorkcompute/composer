# Contributing

Bug reports, ideas and pull requests are welcome.

- **Bugs and ideas:** [open an issue](https://github.com/newyorkcompute/composer/issues/new/choose). The [roadmap](https://github.com/newyorkcompute/composer/issues/196) shows what comes next and what is not planned for now.
- **Larger changes:** open an issue first, so we can agree on the approach before you spend time on it.

## Making a change

1. Fork the repository and set it up as in the [quick start](README.md#quick-start).
2. Work on a branch. Commit messages and pull request titles follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/), such as `fix(desktop): keep the selection after undo`.
3. Add a test for anything that could break again.
4. Push. A hook runs the type check, the tests related to your change and a few other checks first.
5. Open a pull request, and add a screenshot or a short video if the change can be seen or heard.

Tests never call paid AI services. If you try a change with your own API keys, the requests cost you money.

[`AGENTS.md`](AGENTS.md) explains how the code is organized and what each package may depend on. It is written for AI coding agents, but the rules are the same for people. You may use such agents. Please read and test what they write before you open the pull request.

## License

Your contribution is released under the [MIT license](LICENSE), like the rest of Composer. If you add code, sounds, fonts or models made by others, check that their license allows it, and list them in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
