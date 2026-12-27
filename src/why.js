// One plain sentence on why a declaration causes a symptom. Shown only after the line has been proven guilty by measurement.
const CONTEXT = {
  transform: 'A transform', translate: 'translate', scale: 'scale', rotate: 'rotate', filter: 'A filter', 'backdrop-filter': 'backdrop-filter',
  perspective: 'perspective', 'will-change': 'will-change', opacity: 'Opacity below 1', isolation: 'isolation', contain: 'contain',
  'mix-blend-mode': 'A blend mode', 'clip-path': 'clip-path', mask: 'A mask',
};

export function why(d, type, name, z, inside) {
  const p = d.prop, v = d.value;
  if (type === 'sticky') {
    if (/^overflow/.test(p)) return `Any overflow other than visible or clip turns ${d.selector} into a scroll area of its own. ${name} now sticks to that box, and that box never scrolls.`;
    if (/height|align|display/.test(p)) return `A sticky element can only travel inside its parent, and this line leaves no room to travel.`;
    return `With this line on, ${name} has nothing to stick to while the page scrolls.`;
  }
  if (type === 'covered') {
    if (CONTEXT[p]) return `${CONTEXT[p]} starts a new stacking context. Every z-index inside ${d.selector} is then compared only inside it, so ${z ? `the ${z} on ${name}` : 'no number'} can’t climb over what comes after it.`;
    if (inside && /^(z-index|position)$/.test(p)) return `This line starts a new stacking context. Every z-index inside ${d.selector} is then compared only inside it, so the ${z} on ${name} counts for nothing outside.`;
    if (p === 'z-index') return `This lifts ${d.selector} above the layer that ${name} lives in.`;
    if (p === 'position') return `Positioned boxes are painted over unpositioned ones, and this line makes ${d.selector} positioned.`;
    return `This line is what places the two boxes on top of each other.`;
  }
  if (type === 'missing') {
    if (p === 'opacity') return 'The element takes up its space but is painted fully transparent.';
    if (p === 'display') return `Nothing inside ${d.selector} is rendered at all.`;
    if (p === 'visibility') return 'The space is kept, but nothing in it is painted.';
    if (/height|width/.test(p)) return `The box is squeezed to ${v}, and whatever doesn’t fit is cut off.`;
    if (/^overflow|clip/.test(p)) return 'The content lies outside its box, and this line cuts off everything outside.';
    if (/left|top|right|bottom|inset|transform|translate|margin|text-indent/.test(p)) return 'The element is there, but moved to where nobody can see it.';
    return 'With this line on, the element ends up with no visible area.';
  }
  // scroll, sticksOut
  if (/^min-(width|inline-size)$/.test(p)) return `min-width always wins over width and max-width, so ${d.selector} stays ${v} wide even when there is less room.`;
  if (/^(width|inline-size|flex-basis)$/.test(p) && /\d/.test(v)) return /vw/.test(v) ? `${v} is measured from the whole window and ignores the padding and margins around ${d.selector}.` : `${d.selector} is ${v} wide no matter how ${type === 'sticksOut' ? 'little room its parent has' : 'narrow the screen is'}.`;
  if (/max-content/.test(v)) return 'max-content makes the box as wide as its text on one single line, however long that is.';
  if (p === 'white-space') return 'The text is not allowed to wrap, so its box grows as long as the text.';
  if (/^grid/.test(p)) return 'These columns have a minimum width that adds up to more than the space there is.';
  if (/^flex/.test(p)) return 'The items are not allowed to shrink or wrap when the row runs out of room.';
  if (p === 'display' && /flex|grid/.test(v)) return 'Items in this row refuse to get narrower than their longest word.';
  if (/^margin/.test(p)) return 'The margin pushes the box past the edge of its parent.';
  if (p === 'box-sizing') return 'The padding is added on top of the width, and the sum doesn’t fit.';
  if (/^padding/.test(p)) return 'This padding takes room that the content needs, and together they don’t fit.';
  if (/^(left|right|inset.*|transform|translate|position)$/.test(p)) return 'The box is moved, and the page grows sideways to keep it reachable.';
  if (/letter-spacing|font|text/.test(p)) return 'It makes a single word wider than the space it has, and words don’t break by default.';
  return 'With this line on, the box needs more width than there is.';
}
