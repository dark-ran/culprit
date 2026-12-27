// Five broken pages. Each has one real, common bug hidden in an ordinary stylesheet.
const header = (extra = '') => `<header class="site-header"><div class="wrap site-header__row"><a class="logo" href="#">Fernway</a>${extra || '<nav class="nav"><a href="#">Plants</a><a href="#">Care</a><a href="#">Visit</a></nav>'}</div></header>`;
const footer = '<footer class="site-footer"><div class="wrap site-footer__row"><span>Fernway Plant Shop</span><span>Open Tuesday to Sunday</span></div></footer>';
const page = (title, body) => `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width">\n<title>${title}</title>\n</head>\n<body>\n${body}\n</body>\n</html>`;
const leaf = (a, b) => `<svg viewBox="0 0 120 90" role="img" aria-label="Plant"><rect width="120" height="90" fill="${a}"/><path d="M60 82C58 50 40 38 22 34c4 20 16 32 38 36m0 12c0-36 14-52 40-58-2 28-16 44-40 50" fill="${b}"/></svg>`;

export const SAMPLES = [
  {
    id: 'scroll', label: 'Scrolls sideways', width: 390,
    html: page('Fernway', `<div class="page">
${header()}
<section class="section"><div class="wrap stack"><h1>Plants that survive you</h1><p class="muted">Hard to kill, easy to love. Delivered in a box with air holes.</p><a class="btn" href="#">See the survivors</a></div></section>
<section class="section section--wash"><div class="wrap"><ul class="cards">
<li class="card"><figure class="card__art">${leaf('#dcebe1', '#1f6b4a')}</figure><div class="card__body"><h3>Snake plant</h3><p class="muted small">Water it monthly, or don’t.</p><p class="card__price">$24</p></div></li>
<li class="card"><figure class="card__art">${leaf('#f0e2d8', '#7a8f3c')}</figure><div class="card__body"><h3>ZZ plant</h3><p class="muted small">Thrives on neglect.</p><p class="card__price">$31</p></div></li>
<li class="card"><figure class="card__art">${leaf('#e3e6f1', '#35706f')}</figure><div class="card__body"><h3>Pothos</h3><p class="muted small">Tells you when it’s thirsty.</p><p class="card__price">$18</p></div></li>
</ul></div></section>
<section class="section"><div class="wrap signup"><div class="stack"><h2>One letter a month</h2><p class="muted">When to water, when to leave it alone.</p></div><form class="signup__form"><input class="signup__field" type="email" placeholder="you@example.com" aria-label="Email"><button class="btn" type="button">Sign up</button></form></div></section>
${footer}
</div>`),
    css: `/* ---------- shop cards ---------- */
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: var(--gap);
}
.card {
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--paper);
}
.card__art svg {
  width: 100%;
}
.card__body {
  padding: 14px 16px 18px;
}
.card__price {
  margin-top: 8px;
  font-weight: 700;
}

/* ---------- newsletter ---------- */
.signup {
  display: grid;
  gap: 18px;
}
.signup__form {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.signup__field {
  flex: 1;
  min-width: 460px;
  padding: 10px 14px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--paper);
}
.signup__field:focus {
  outline: 2px solid var(--leaf);
}
@media (min-width: 800px) {
  .signup {
    grid-template-columns: 1fr 1fr;
    align-items: center;
  }
}
`,
  },
  {
    id: 'sticky', label: 'Sticky won’t stick', width: 390,
    html: page('Fernway care guide', `<div class="page">
${header()}
<main class="wrap guide"><p class="crumbs small muted">Care / Watering</p><h1>How to water almost anything</h1>
<p>Most houseplants die of kindness. Before you reach for the can, push a finger two knuckles deep into the soil. If it comes out clean, wait.</p>
<div class="tip"><h3>The pot test</h3><p>Lift the pot after watering and remember the weight. When it feels half as heavy, water again.</p></div>
<h2>From above or below?</h2><p>Water from above until it runs out of the bottom. Empty the saucer after ten minutes. Watering from below is fine for violets, which hate wet leaves.</p>
<h2>Winter</h2><p>Growth slows down when the light goes. Halve the water from November to February and stop feeding altogether.</p>
<ul class="steps"><li>Check the soil, not the calendar.</li><li>Use water at room temperature.</li><li>Empty the saucer.</li><li>Turn the pot a quarter.</li></ul>
<h2>When it goes wrong</h2><p>Yellow leaves at the bottom usually mean too much water. Brown, crisp tips mean too little, or very dry air. Both are easier to fix than they look.</p>
<p>If the soil smells sour, take the plant out, cut away the soft roots and start over in fresh, dry soil. Then leave it alone for a week.</p></main>
${footer}
</div>`),
    css: `/* ---------- keep the header in view ---------- */
.site-header {
  position: sticky;
  top: 0;
  z-index: 10;
}

/* ---------- page shell ---------- */
.page {
  display: flow-root;
  min-height: 100vh;
  overflow-x: hidden;
}

/* ---------- guide ---------- */
.guide {
  max-width: 680px;
  padding-top: 24px;
  padding-bottom: 48px;
}
.guide > * + * {
  margin-top: 16px;
}
.guide h2 {
  margin-top: 32px;
}
.crumbs {
  letter-spacing: 0.02em;
}
.tip {
  padding: 16px 18px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--wash);
}
.steps li {
  padding: 10px 0;
  border-bottom: 1px solid var(--line);
}
.steps li:last-child {
  border-bottom: 0;
}
`,
  },
  {
    id: 'covered', label: 'z-index 9999', width: 390,
    html: page('Fernway orders', `<div class="page">
${header('<div class="account"><button class="account__button btn btn--quiet" type="button">Sam</button><ul class="account__menu"><li><a href="#">Orders</a></li><li><a href="#">Addresses</a></li><li><a href="#">Gift cards</a></li><li><a href="#">Sign out</a></li></ul></div>')}
<main class="wrap orders"><section class="summary"><h1>Your orders</h1><p>Two boxes are on their way.</p><a class="btn" href="#">Track them</a></section>
<ul class="list"><li class="order"><div><h3>Snake plant</h3><p class="muted small">Arrives Thursday</p></div><strong>$24</strong></li><li class="order"><div><h3>Terracotta pots, set of 3</h3><p class="muted small">Arrives Friday</p></div><strong>$39</strong></li><li class="order"><div><h3>Pothos</h3><p class="muted small">Delivered 2 December</p></div><strong>$18</strong></li></ul></main>
${footer}
</div>`),
    css: `/* ---------- header, smoother on scroll ---------- */
.site-header {
  transform: translateZ(0);
}

/* ---------- account menu ---------- */
.account {
  position: relative;
}
.account__menu {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  z-index: 9999;
  width: 190px;
  padding: 8px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--paper);
  box-shadow: 0 12px 30px rgb(0 0 0 / 0.16);
}
.account__menu a {
  display: block;
  padding: 8px 12px;
  border-radius: 6px;
  text-decoration: none;
}
.account__menu a:hover {
  background: var(--wash);
}

/* ---------- orders ---------- */
.orders {
  padding-top: 20px;
  padding-bottom: 40px;
}
.summary {
  position: relative;
  z-index: 1;
  display: grid;
  gap: 12px;
  justify-items: start;
  padding: 28px 22px;
  border-radius: var(--radius);
  color: #ffffff;
  background: var(--leaf);
}
.summary .btn {
  border-color: #ffffff;
}
.list {
  margin-top: 18px;
}
.order {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--gap);
  padding: 14px 0;
  border-bottom: 1px solid var(--line);
}
`,
  },
  {
    id: 'twice', label: 'Takes two lines', width: 390,
    html: page('Fernway workshop', `<div class="page">
${header()}
<section class="section"><div class="wrap stack"><h1>Repotting workshop</h1><p class="muted">Saturday, 10 to 12. Bring a plant that has given up.</p></div></section>
<section class="section section--wash"><div class="wrap"><div class="ticket"><div class="ticket__main"><h2>Seat for one</h2><p class="muted">Soil, pots and coffee included.</p></div><div class="ticket__side"><strong>$35</strong><a class="btn" href="#">Book</a></div></div></div></section>
<section class="section"><div class="wrap stack"><h2>What you’ll learn</h2><p>How to loosen roots, pick a pot and stop worrying.</p></div></section>
${footer}
</div>`),
    css: `/* ---------- ticket ---------- */
.ticket {
  display: flex;
  justify-content: space-between;
  gap: var(--gap);
  width: 560px;
  min-width: 520px;
  padding: 20px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--paper);
}
.ticket__main {
  flex: 1;
}
.ticket__side {
  display: grid;
  gap: 10px;
  align-content: center;
  padding-left: 20px;
  border-left: 2px dashed var(--line);
  text-align: center;
}
.ticket__side strong {
  font-size: 1.4rem;
}
`,
  },
  {
    id: 'ghost', label: 'Nothing looks too wide', width: 390,
    html: page('Fernway delivery', `<div class="page">
${header()}
<main class="wrap visit"><h1>We deliver by bike</h1><p>Six days a week, inside the ring road. Bigger plants come by van.</p>
<ul class="days">
<li data-tip="9 to 5">Mon</li><li data-tip="9 to 5">Tue</li><li data-tip="9 to 5">Wed</li><li data-tip="9 to 5">Thu</li><li data-tip="Late slots until 9 pm">Fri</li><li data-tip="Mornings only, book by Thursday">Sat</li>
</ul>
<p class="muted">Tap a day to see the hours.</p></main>
${footer}
</div>`),
    css: `/* ---------- delivery days ---------- */
.visit {
  padding-top: 28px;
  padding-bottom: 48px;
}
.days {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 8px;
  margin: 24px 0 14px;
  padding: 0;
  list-style: none;
}
.days li {
  position: relative;
  padding: 14px 0;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  text-align: center;
  font-weight: 600;
}
.days li::after {
  content: attr(data-tip);
  position: absolute;
  bottom: calc(100% + 6px);
  left: 50%;
  transform: translateX(-50%);
  padding: 6px 10px;
  border-radius: 6px;
  background: var(--ink);
  color: #fff;
  font-size: 0.85rem;
  font-weight: 400;
  white-space: nowrap;
  opacity: 0;
}
.days li:hover::after {
  opacity: 1;
}
`,
  },
  {
    id: 'markup', label: 'No line at fault', width: 390,
    html: page('Fernway help', `<div class="page">
${header()}
<main class="wrap help"><h1>Lost parcel?</h1><p>Paste your tracking link into the form and we’ll chase it.</p>
<div class="answer"><h3>Example</h3><p class="answer__link">https://parcels.example.com/t/9f2c71e0b84d4a55c1d0773aa92be6410c55ef27d1e8</p></div>
<p class="muted">We answer within a day, except on Mondays, when we water.</p></main>
${footer}
</div>`),
    css: `/* ---------- help ---------- */
.help {
  padding-top: 28px;
  padding-bottom: 48px;
}
.help > * + * {
  margin-top: 16px;
}
.answer {
  padding: 16px 18px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--wash);
}
.answer__link {
  margin-top: 6px;
  color: var(--leaf);
  font-family: ui-monospace, monospace;
  font-size: 0.95rem;
}
`,
  },
];
