# Architecture and use cases

A web app that runs in the browser of a phone. There is no server of its own and no account: records stay on the phone.

```mermaid
flowchart LR
  subgraph phone[On the phone]
    subgraph web[Web app]
      screens[Four tabs and the sheets on top<br>js/views, js/sheets]
      move[Runs and walks<br>live, track, steps, gpx, map, pulse]
      eat[Meals<br>foods, typed, plate, ideas, pack, reader]
      food[Food graph<br>links]
      ways[Map graph<br>ways]
      sums[Targets and trends<br>nutrition, insights]
      store[What is on screen, and the checks on every record<br>store, model]
    end
    db[(IndexedDB)]
  end
  maps[OpenFreeMap]
  ai[Gemini or Claude]
  packs[Open Food Facts]
  screens --> move & eat & sums
  eat --> food
  move --> ways
  move & eat & sums --> store --> db
  move -->|area on the map| maps
  eat -->|photo or words, a short food list| ai
  eat -->|number on the pack| packs
  ways <-->|a link, when somebody sends one| other[Somebody else's phone]
```

## What holds it together

- `js/store.js` is the only way to change a record, and `js/model.js` checks each one on the way in. Backups and files go through the same checks.
- `js/track.js` turns positions into a run. It loads no other file, so programs other than a browser can run it too.
- `js/phone.js` is the way to an app that shows this page inside it and can do more than a browser, such as recording with the phone locked. In a browser there is none, and whatever needs one is left out.
- `js/sheets/index.js` loads a sheet the first time it is opened.
- `sw.js` keeps the files for offline use. `tools/build_sw.mjs` writes it, and phones only get a change once it has run.
- Three services are asked, each for one thing and only when it is needed. The page's security policy refuses any other.
- A route goes from one phone to another inside a link that a person sends, in the part after `#`, which browsers don't pass on to the website. So there is no server for it, and nobody can look up who runs where.

## Use cases

```mermaid
flowchart LR
  you((You))
  subgraph move[Move]
    m1([Record a run or a walk])
    m3([See route, splits and zones])
    m4([Measure your heart rate])
    m5([Bring in and send on activity files])
    m7([Find a route near you, and follow it])
    m8([Send a route to somebody])
  end
  subgraph eat[Eat]
    e1([Search 1,200 foods])
    e2([Scan a pack])
    e3([Log a meal from a photo or in words])
    e4([Add what goes with it])
    e5([Find a similar food])
    e6([Repeat an earlier meal])
  end
  subgraph back[Look back and keep]
    b1([See the day, a week or three months])
    b2([Check vitamins and minerals])
    b3([Set your targets])
    b4([Back up and restore])
  end
  you --- m1 & m3 & m4 & m5 & m7 & m8
  you --- e1 & e2 & e3 & e4 & e5 & e6
  you --- b1 & b2 & b3 & b4
  m3 --- maps[OpenFreeMap]
  m4 --- camera[Camera]
  m7 & m8 --- other[Somebody else, by link]
  e2 --- packs[Open Food Facts]
  e3 --- ai[Gemini or Claude, if you choose them]
```
