// Flat silhouettes for the club crests. crest-trace.py turns them into SVG paths.
const flat = 'Square image. One bold solid pure-black silhouette centred on a pure white background with a wide margin, like a heraldic football club emblem drawn by a master logo designer. Strictly two tones, black and white, hard clean edges, smooth confident curves, few details so it stays readable at 24 pixels. No outline, no grey, no texture, no text, no border, no shield. '
export const images = [
  { id: 'crest-horse', plain: true, prompt: flat + 'Subject: a powerful horse leaping toward the right in full side profile, front legs tucked, hind legs driving off, arched neck, flowing mane and tail in three or four broad shapes. A few white cuts separate the legs and jaw.' },
  { id: 'crest-markhor', plain: true, prompt: flat + 'Subject: the head of a markhor mountain goat in three-quarter profile facing right, with two very tall tightly corkscrewed horns rising upward in a V and a long pointed beard. White cuts mark the eye, the jaw and the spiral grooves of the horns.' },
  { id: 'crest-polo', plain: true, prompt: flat + 'Subject: a polo player on a galloping horse in side profile facing right, mallet swung high behind the shoulder, compact composition that fills a circle.' },
  { id: 'crest-fort', plain: true, prompt: flat + 'Subject: a small Himalayan mountain fort tower seen from the front: tapering square stone tower with a wooden overhanging upper balcony storey, flat roof with a small carved finial, two rows of narrow windows as white cuts, stepped stone base.' },
]
