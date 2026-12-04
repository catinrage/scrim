## Summary

<!-- Briefly describe what this Pull Request changes and why. Link any related issues (e.g., Fixes #123). -->

## Type of change

- [ ] Bug fix
- [ ] Feature / gameplay addition
- [ ] Balance / content tuning
- [ ] Refactor / cleanup
- [ ] Documentation / chore

## Verification checklist

- [ ] `bun run typecheck` passes cleanly
- [ ] `bun run test` passes cleanly
- [ ] `bun tools/build.ts` builds cleanly
- [ ] Golden master (`tests/golden/`) is unchanged, **or** was re-recorded in its own dedicated commit with the reason stated
- [ ] New sim state fields/events have field groups/filter classes, sim stays pure (`smath`, no `Math.random`/`Date`/`performance.now`), and no `console.log` was added in `src/`
- [ ] Visual/UI changes were verified with screenshots (if applicable)

## License & Contributor Grant (required)

- [ ] I have read [LICENSE](LICENSE) and [CONTRIBUTING.md](CONTRIBUTING.md). I confirm that I have full authority to submit this contribution and that I grant **catinrage** the perpetual, worldwide, non-exclusive, irrevocable, royalty-free Contributor License Grant described in [CONTRIBUTING.md](CONTRIBUTING.md).
