# ADR-2: A map graph on the phone, and routes shared by link

**Status:** Accepted
**Date:** 25 December 2026
**Deciders:** Owner of the project

## Context

The app knows where somebody has run and walked. From that it should suggest routes, to the person and to other people who use the app.

- There is no server and no account, and what is recorded stays on the phone.
- A run mostly begins and ends at somebody's home, often at the same time of day. A collection of such runs shows who lives where and when they are out.
- It has to work without anybody setting something up.

## Decision

**A map graph** in `js/ways.js`. It lays the runs and walks on the phone over each other, together with the routes that somebody sent. Its places are where these lines cross the sides of squares of 40 m, and its links are the pieces between them. Where two runs meet, one can turn from one into the other, so new rounds of a chosen length are made of pieces of several. It is made whenever it is needed, and never saved.

**A route as a link.** "Share as a route" puts the way of a run into a link, to be sent with any messenger. Whoever opens it sees the route on the map and can run it. Once they keep it, it is part of their own map graph and of their suggestions.

## Options considered

### A: On the phone, shared by link

| Complexity | Cost | Scalability | Familiarity |
| --- | --- | --- | --- |
| Low, one file for the graph and one for its screens | Nothing to set up | Each phone works for itself | Plain JavaScript like the rest |

**Pros:** nobody holds a collection of where people run, it works offline, and there is nothing to look after. **Cons:** a route only reaches those who get its link. Somebody without any runs sees no suggestions before that.

### B: A server that collects routes from everybody

| Complexity | Cost | Scalability | Familiarity |
| --- | --- | --- | --- |
| High | An account with a provider, and somebody who answers for the data | Grows with the number of people | New |

**Pros:** suggestions from strangers, also on the first day. **Cons:** people have to agree, be able to take it back, and be hidden well even where only a few run. It needs protection against made-up routes, too.

### C: A service that makes routes from a street map

| Complexity | Cost | Scalability | Familiarity |
| --- | --- | --- | --- |
| Low | A key, and its limits | Up to the service | New |

**Pros:** rounds anywhere, without a single run. **Cons:** each question tells the service where somebody is. It knows the streets, but not which of them people like to run. Not tried.

## Trade-offs

- Whoever has a link can open it. So it holds the way and its name, and nothing about when or how fast. The first and last 250 to 400 m can be left out, which is offered first.
- A link can come from anybody. Its length, its letters and each position are checked, and nothing is kept before the person says so.
- Suggestions use only ways that somebody has taken. They don't lead through a river, but they don't know either whether a way is closed today.
- What somebody has run themselves is no news to them, so only one of those is offered while there is something else.

## Measured

In 24 made-up towns whose streets are known, with positions that are a few metres off, asking for 5 km:

| | One run | One person, four runs | Three people, five runs each |
| --- | --- | --- | --- |
| Suggestions, up to four | 1.7 | 4 | 4 |
| Towns without any | 3 | 0 | 0 |
| Half of them within this much of 5 km | 12% | 6% | 2% |
| Farthest from any street | 22 m | 22 m | 22 m |

With 500 runs, and the processor slowed down to a quarter, the first list came after about 3 seconds, and the screen never stood still for more than a tenth of a second.

Two made-up people went through all of it in Chromium: one shares a run, the other opens the link, keeps the route, gets it suggested and follows it. The same screens work in WebKit, the engine of Safari. No real runs were used, and it has not been tried on a real iPhone yet.

## Consequences

- Easier: a good run becomes something that others can use.
- Harder: links that were sent once have to stay readable. The first two letters say which form they have.
- To look at again: option B, should suggestions from strangers be wanted.

## Action items

1. [x] Map graph with tests, the screens and the link
2. [ ] Try it on a real iPhone, with real runs
