# ADR-1: Two knowledge graphs, both inside the project

**Status:** Accepted
**Date:** 24 December 2026
**Deciders:** Owner of the project

## Context

Tokens were spent on reading things nobody needed, in two places.

- **Claude working on this code.** In one long session, opening the app's own files took about 440,000 tokens, counted as four characters each. That was 61% of everything the tools returned. `js/store.js` alone was opened 19 times, and what enters a session is read again with each later request.
- **The app asking Gemini or Claude about a meal.** Every question carried all 1,203 foods, about 14,000 tokens in all.

The app has no build step and no dependencies, and it should stay that way. What somebody eats must not leave the phone unless they ask for it.

## Decision

**A code graph** in `tools/graph.mjs`. It reads the source when it is asked and answers one question at a time: where a part is, its code, what it uses, what uses it, its tests. It knows this app's own links: messages between the web app and the iPhone app, saved keys, sheets, styles, websites. `CLAUDE.md` tells each session to ask it before opening files.

**A food graph** in `js/links.js`. It links words to foods, foods that are eaten together, foods of one kind, and what they hold. It offers what goes with a meal, shows similar foods with more of what somebody's week was low in, and picks the few foods an AI needs for one question.

## Options considered

### A: Small programs in the project, run when asked

| Complexity | Cost | Scalability | Familiarity |
| --- | --- | --- | --- |
| Medium, 460 lines in two files | Nothing to install | Reads this project in half a second | Plain JavaScript like the rest |

**Pros:** never out of date, knows the app's own links, works in every new cloud session. **Cons:** has to be looked after here.

### B: A graph file that is kept in the project

| Complexity | Cost | Scalability | Familiarity |
| --- | --- | --- | --- |
| Low | Nothing to install | One large file | Plain JavaScript |

**Pros:** no reading of the source. **Cons:** out of date after each change, and it clashes whenever two changes meet.

### C: A finished tool, such as Graphify, code-review-graph or CodeGraph

| Complexity | Cost | Scalability | Familiarity |
| --- | --- | --- | --- |
| Low here, high inside | Set up on every computer and in every cloud session | Large projects, many languages | New |

**Pros:** looked after by others. **Cons:** doesn't know the messages to the iPhone app or the saved keys, and more foreign code to trust. Judged by their package pages only, not tried on this code.

## Trade-offs

- JavaScript is followed exactly, and `tests/graph.test.mjs` compares the result with the real modules. Swift is followed by name, and only where the code says which type is meant: a link can be missing there, but it is not guessed.
- The AI gets the everyday foods and whatever the words can mean, instead of all foods. A dish that is missing on the list is matched by its name on the phone. With each food named as in the app, 99.5% still find the same entry.
- The short list is never made from somebody's own meals, although that would make it better, because it would tell Google or Anthropic what they eat.
- Typical plates are written by hand, for the morning, for lunch and dinner, and for snacks. What somebody eats themselves comes first, at that meal and then at any. The plates always fill up what is left. In the first version they stopped once a food had been logged five times, and there were few for breakfast and snacks, so it only seemed to work at dinner.

## Measured

| Tokens | Before | With a graph |
| --- | --- | --- |
| Twelve typical questions about the code | 70,000 with whole files, 19,500 with a careful search | 11,200 |
| What building the food graph took to read | 68,000 for the 18 files involved | 23,200 in 7 lookups |
| One meal for Gemini or Claude, without the photo | 13,900 | 2,000 to 2,700 |

Counted with the last tokenizer that Anthropic published, so newer models count a little differently. Whole sessions were not compared, and no real AI has read a meal with the short list yet.

## Consequences

- Easier: finding the way in the code, and seeing what a change touches, also in the iPhone app.
- Harder: a new kind of link, such as another store for saved data, has to be taught to `tools/graph.mjs`.
- To look at again: past a few hundred files or with a third language, option C. Links between runs and meals are not there yet.

## Action items

1. [x] Code graph with tests, and `CLAUDE.md`
2. [x] Food graph with tests, in the add sheet, the food sheet and the meal reader
3. [ ] Compare the short list with real answers from Gemini and Claude, which needs a key
