# Culprit

**Finds the CSS line that broke your page, by switching lines off until it's fixed.**

Try it: https://dark-ran.github.io/culprit/

![Left: a dropdown menu opens behind a banner. Right: Culprit has switched off one line, the menu is in front, and the line is named](docs/found.png)

Your page scrolls sideways on phones. The sticky header doesn't stick. The menu has `z-index: 9999` and still opens behind the banner. The line that causes it is usually nowhere near the thing that looks broken, so you do what everyone does: comment out half the stylesheet, reload, and repeat.

Culprit does that for you, in a real browser, and tells you:

- **which line did it** (or which two lines, when neither fix works alone)
- **why** that line has that effect
- **a gentler fix than deleting it**, when there is one, tested at a phone and a desktop width before you see it
- **the same bug as a tiny page**, ready to paste into a bug report

It is for anyone who writes CSS, and most of all for people still learning it. On Stack Overflow, [How does the "position: sticky;" property work?](https://stackoverflow.com/questions/43707076), asked by someone whose header didn't stick, has more than 500 votes.

## Use it

1. Open the [live page](https://dark-ran.github.io/culprit/) and try one of the six broken pages.
2. For your own page, choose **Use your own page**. Then either
   - drag the bookmark to your bookmarks bar and click it on any live site, or
   - paste HTML and CSS, or drop the files.
3. Culprit measures the page and says what is wrong. If it missed what you see, press **Pick an element** and click the thing.

Nothing is uploaded. Pasted scripts are removed, and the page runs in a frame where scripts are off. Text typed into forms is not copied by the bookmark. Images and fonts with a full web address still load from wherever they live. Pictures that are only on your computer don't, and Culprit says so. Embedded pages are kept as empty boxes.

## How it works

Culprit never reads the CSS and guesses. Every answer comes from changing the stylesheet, letting the browser lay the page out, and measuring.

1. **Measure.** "Broken" has to be a yes/no question. Does the document scroll sideways past this element? Does the header stay at its offset after a scroll? Is this element the top one at 15 points across its own box?
2. **Shrink.** Switch off groups of declarations while the page stays broken in the same way. This is delta debugging ([Zeller and Hildebrandt, 2002](https://doi.org/10.1109/32.988498)), first over rules, then over declarations.
3. **Accuse.** Put everything back and switch off one line at a time. A line is guilty if that alone fixes the page. This step matters because CSS lines hide each other: step 2 alone can keep a `height` and drop the `transform` that really did it.
4. **Look for accomplices.** If no single line is enough, look for pairs and triples, and after that for the smallest group that has to go together. If the page is broken with no CSS at all, say so, and test the line that is missing instead.
5. **Rank.** When several lines would fix it, prefer the one that moves the least of everything else, at the width you're looking at and at a second one (390px or 1280px).

Lines are switched off by overwriting them with spaces, so line numbers match your file. Minified files are spread out to one declaration per line first.

## Does it work?

Three tests: bugs people asked about, bugs on live sites, and bugs planted by a script.

### On Stack Overflow questions

`npm run bench:so` fetches the code from 18 well-known questions about `position: sticky`, `z-index` and overflowing boxes (9 to 535 votes, all with an accepted answer) and runs Culprit on it, exactly as it was posted. Culprit is told which element the question is about, as if you had picked it, and has to find the line. The comparison with the accepted answer was made by the AI coding assistant, reading both. No script or outside reviewer checked it, and every verdict is in the results file.

| Compared with the accepted answer | Questions |
|---|---|
| Same fix, or the same reason | 11 |
| A different fix that also works | 5 |
| Saw nothing wrong | 2 |

For example, [z-index not working with fixed positioning](https://stackoverflow.com/questions/5218927) (535 votes): the element has a `z-index` but no `position`, so the number does nothing. [100% wide textarea](https://stackoverflow.com/questions/271067) (486 votes): `box-sizing: border-box`. [Child overflowing its flex parent](https://stackoverflow.com/questions/43809612) (113 votes): `min-width: 0`.

The first run was worse. It blamed a background colour for the 535-vote question. Those mistakes were fixed in Culprit, so read this as "what it handles now", not as a blind test. Questions about other things, such as sticking to the left edge, were left out. The questions were chosen, not sampled at random. Results are in [`bench/stackoverflow.json`](bench/stackoverflow.json).

### On planted bugs

`npm run bench` takes nine free Bootstrap templates (about 5,000 declarations each), plants one bad line, from a fixed list of 27, in a random rule, and checks whether Culprit names that exact line. For everything but sideways scroll, Culprit is told which element looks wrong.

| Symptom | Bugs planted | Named first | Somewhere in the list |
|---|---|---|---|
| Page scrolls sideways | 93 | 90 | 93 |
| Element is missing | 109 | 109 | 109 |
| Behind something despite its z-index | 78 | 78 | 78 |
| Sticky doesn't stick | 26 | 26 | 26 |
| **All** | **306** | **303 (99%)** | **306** |

On a desktop PC the typical search took about a second, and the slowest under two. In the three that weren't named first, another line fixed the page too, and moved no more than the planted one did. Every case is in [`bench/results.json`](bench/results.json).

A planted bug is easier than a real one, because there is always one line to find. A planted line only counts when it visibly breaks the page. The fifth kind of trouble, an element sticking out of its parent, is not in the benchmark.

### On real sites

`npm run bench:real` opens live home pages and clicks the bookmark on them, the same way you would. These five could be dragged sideways on 27 December 2026:

| Site and window | Too wide by | Lines of CSS | Time | Line it named | Fix it suggested |
|---|---|---|---|---|---|
| [apache.org](https://www.apache.org), 768px | 293px | 3,653 | 2.1 s | `width: 500px` on the search form inside the closed menu | `width: min(500px, 100%)` |
| [vuejs.org](https://vuejs.org), 768px | 8px | 3,732 | 8.1 s | `margin-right: 10px` on the search icon | `min-width: 0` on `.content`, the flex item around it |
| [haskell.org](https://www.haskell.org), 768px | 6px | 2,528 | 1.6 s | `margin-left: auto` on `.container` | `max-width: 100%` on `.container` |
| [lesscss.org](https://lesscss.org), 768px | 2px | 3,346 | 1.5 s | `width: 750px` on `.container` | `width: min(750px, 100%)` |
| [nodejs.org](https://nodejs.org/en), 390px, on some visits | 11px | 4,354 | 3.2 s | `padding-inline` on a hidden tooltip | anchor that tooltip to the right edge |

The margins on vuejs.org and haskell.org are not wrong in themselves. They are the last bit that doesn't fit, so Culprit says "this line tips it over" and points at the fix instead.

![Culprit on the Apache home page: a 500px wide search form inside a closed menu](docs/apache.png)

Each of the first four fixes was tested on Culprit's copy of the page, at 768px and at 1280px. The overflow was gone and nothing around the fix moved. On apache.org the search form is closed at 1280px, so that width still needs a look by hand. The fixes have not been sent to the sites.

It failed on two others that day. elixir-lang.org blocks other tabs, so the page never arrived. On r-project.org the copy did not have the 13px overflow that the real page has. All of it is in [`bench/real-sites.json`](bench/real-sites.json).

The nastiest one comes and goes. Nothing you can see on the [Node.js home page](https://nodejs.org/en) is too wide, but its sponsor logos change order, and with some orders the page slid sideways by 3 to 11 pixels on a phone that day. The results file has one broken visit, at 390px, and six fine ones, at 360px. The screenshot below is from another broken visit, at 360px, with a different logo at the edge. Both times Culprit went through 4,354 lines and named a line of the tooltip nobody can see on that logo: its padding once, its width the other time. It also cut the page in the screenshot down to a small example that still scrolls.

![Culprit on the Node.js home page, naming a line of the hidden tooltip](docs/nodejs.png)

## What it can't do

- It knows five kinds of broken: scrolls sideways, sticks out sideways from its parent, covered, missing, doesn't stick. "It looks ugly" is not one of them.
- Its test window has no scrollbar. A `width: 100vw` that is too wide only because of the scrollbar gets a note, not a verdict.
- Covered means that a box with a background or a picture lies on top. Text that runs into other text goes unnoticed, and so does a see-through `::before` or `::after`.
- Line numbers are for the CSS the browser got. If yours is built from Sass or Tailwind, search your source for the selector it names.
- It tests the page as it is right now. Bugs that need a hover, an open menu or a script have to be on screen when you click the bookmark.
- Some sites block other tabs from talking to them, and some stylesheets can't be read by other sites. Culprit says so when that happens.

## Run it yourself

There is nothing to build and nothing to install to use it.

```sh
npm start                 # http://127.0.0.1:4180
npm test                  # the CSS reader and the shrinking step
npm install               # Playwright, only for the ones below (they use Chrome at /usr/bin/google-chrome, or set CHROME=/path/to/chrome)
npm run test:browser      # every flow, at six screen sizes
npm run bench             # planted bugs
npm run bench:so          # Stack Overflow questions
npm run bench:real        # live sites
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
- Demo video: the voice is synthetic, [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0), voice `af_heart`
- Method: Andreas Zeller and Ralf Hildebrandt, *Simplifying and Isolating Failure-Inducing Input*, IEEE Transactions on Software Engineering, 2002

The Fernway plant shop is made up. MIT licensed, see [`LICENSE`](LICENSE).
