# Culprit

**Finds the CSS line that broke your page, by switching lines off until it's fixed.**

Try it: https://dark-ran.github.io/culprit/

![Culprit naming the line that hides a dropdown menu](docs/found.png)

Your page scrolls sideways on phones. The sticky header doesn't stick. The menu has `z-index: 9999` and still opens behind the banner. The line that causes it is usually nowhere near the thing that looks broken, so you do what everyone does: comment out half the stylesheet, reload, and repeat.

Culprit does that for you, in a real browser, and tells you:

- **which line did it** (or which two lines, when neither fix works alone)
- **why** that line has that effect
- **a gentler fix than deleting it**, when there is one, tested at a phone and a desktop width before you see it
- **the same bug as a tiny page**, ready to paste into a bug report

It is for anyone who writes CSS, and most of all for people still learning it. The question "why doesn't `position: sticky` work" has [more than 500 votes](https://stackoverflow.com/questions/43707076) on Stack Overflow.

## Use it

1. Open the [live page](https://dark-ran.github.io/culprit/) and try one of the six broken pages.
2. For your own page, choose **Use your own page**. Then either
   - drag the bookmark to your bookmarks bar and click it on any live site, or
   - paste HTML and CSS, or drop the files.
3. Culprit measures the page and says what is wrong. If it missed what you see, press **Pick an element** and click the thing.

Nothing is uploaded. Pasted scripts are removed, and the page runs in a frame where scripts are off. Text typed into forms is not copied by the bookmark. Images and fonts in your page still load from wherever they live, and embedded pages are kept as empty boxes.

## How it works

Culprit never reads the CSS and guesses. Every answer comes from changing the stylesheet, letting the browser lay the page out, and measuring.

1. **Measure.** "Broken" has to be a yes/no question. Does the document scroll sideways past this element? Does the header stay at its offset after a scroll? Is this element the top one at 15 points across its own box?
2. **Shrink.** Switch off groups of declarations while the page stays broken in the same way. This is delta debugging ([Zeller and Hildebrandt, 2002](https://doi.org/10.1109/32.988498)), first over rules, then over declarations.
3. **Accuse.** Put everything back and switch off one line at a time. A line is guilty if that alone fixes the page. This step matters because CSS lines hide each other: step 2 alone can keep a `height` and drop the `transform` that really did it.
4. **Look for accomplices.** If no single line is enough, look for pairs and triples. If the page is broken with no CSS at all, say so, and test the line that is missing instead.
5. **Rank.** When several lines would fix it, prefer the one that moves the least of everything else, at the width you're looking at and at a second one (390px or 1280px).

Lines are switched off by overwriting them with spaces, so line numbers match your file. Minified files are spread out to one declaration per line first.

## Does it work?

`npm run bench` takes nine free Bootstrap templates (about 5,000 declarations each), plants one bad line in a random rule, and checks whether Culprit names that exact line.

| Symptom | Bugs planted | Named first | Somewhere in the list |
|---|---|---|---|
| Page scrolls sideways | 94 | 91 | 94 |
| Element is missing | 107 | 106 | 107 |
| Behind something despite its z-index | 77 | 77 | 77 |
| Sticky doesn't stick | 28 | 28 | 28 |
| **All** | **306** | **302 (99%)** | **306** |

On a desktop PC the typical search took about a second, and the slowest under two. In the four that weren't named first, another line fixed the page too, and moved no more than the planted one did. Every case is in [`bench/results.json`](bench/results.json).

These bugs were planted, not collected in the wild. A planted line only counts when it visibly breaks the page. The fifth kind of trouble, an element sticking out of its parent, is not in the benchmark.

### A real one

On 27 December 2026 the [Node.js home page](https://nodejs.org/en) could be dragged sideways on a phone, and nothing on it looked too wide. Culprit went through its 4,354 declarations in a few seconds and named a line that belongs to a tooltip nobody can see. The tooltip belongs to the sponsor logo at the edge of the screen.

It is a nasty one to hunt by hand, because it moves. The logos keep changing order. On one visit the page was 9px too wide at 390px. On another, the same day, 390px was fine and it was 6px too wide at 360px.

Culprit also cut the page down to a small example that still scrolls.

![Culprit on the Node.js home page, naming a line of the hidden tooltip](docs/nodejs.png)

## What it can't do

- It knows five kinds of broken: scrolls sideways, sticks out of its parent, covered, missing, doesn't stick. "It looks ugly" is not one of them.
- It tests the page as it is right now. Bugs that need a hover, an open menu or a script have to be on screen when you click the bookmark.
- Some sites block other tabs from talking to them, and some stylesheets can't be read by other sites. Culprit says so when that happens.

## Run it yourself

There is nothing to build and nothing to install to use it.

```sh
npm start                 # http://127.0.0.1:4180
npm test                  # the CSS reader
npm install               # Playwright, only for the two below (they use your installed Chrome)
npm run test:browser      # every flow, at six screen sizes
npm run bench             # the table above
```

| File | What it does |
|---|---|
| `src/engine.js` | the search |
| `src/symptoms.js` | what counts as broken |
| `src/css.js` | finds every declaration and its place in the file |
| `src/page.js` | runs the page in a sandboxed frame with lines switched on and off |
| `src/repro.js` | builds the tiny page |
| `src/why.js` | the explanations |
| `src/grab.js` | the bookmark |
| `src/app.js` | the screen |

## Credits

Made for SyntaxHacks 2026. The code was written during the hackathon with the help of an AI coding assistant (Claude Code). There are no runtime dependencies.

- Fonts: [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk) and [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono), SIL Open Font License, texts in [`licenses/`](licenses)
- Tests: [Playwright](https://playwright.dev) (Apache 2.0)
- Benchmark pages: free templates by [Start Bootstrap](https://startbootstrap.com) (MIT), downloaded when the benchmark runs and not included here
- Method: Andreas Zeller and Ralf Hildebrandt, *Simplifying and Isolating Failure-Inducing Input*, IEEE Transactions on Software Engineering, 2002

The Fernway plant shop is made up. MIT licensed, see [`LICENSE`](LICENSE).
