// Repaints the existing face atlases in place. The layout must stay pixel aligned
// with the source, because the 3D heads read fixed coordinates from it.
const raw = process.env.FACE_SOURCE ?? 'artifacts/art/faces'
const edit = (who) => `The attached image is a flat UV texture atlas for a 3D game head (an unwrapped face, plus separate islands for ears, eyes, teeth and hair). Edit it, keeping EVERY island, outline, eye, nostril, mouth, ear and hairline at EXACTLY the same position, size and shape, same framing, same flat unwrapped look and same background, same square canvas. Do not turn it into a portrait. Change only the surface quality and complexion: photographic, natural human skin with fine pores, subtle colour variation and soft even lighting with no baked highlights or hard shadows, crisp natural eyebrows and eyelashes, and realistic individual hair strands. The person becomes ${who}. No text, no added objects.`
export const style = ''
export const images = [
  { id: 'face-m021', plain: true, ref: raw + '/m021_head.png', prompt: edit('a handsome 24-year-old man from Baltistan with warm light-brown skin, thick black eyebrows, dark brown eyes, short black hair and a short neat black beard') },
  { id: 'face-m001', plain: true, ref: raw + '/m001_head.png', prompt: edit('a 22-year-old man from Baltistan with fair-tan skin, dark brown hair, dark eyes and light stubble') },
  { id: 'face-m007', plain: true, ref: raw + '/m007_head.png', prompt: edit('a 25-year-old man from Baltistan with medium brown sun-tanned skin, very short cropped black hair over the whole scalp, thick black eyebrows, dark brown eyes and light stubble') },
  { id: 'face-m010', plain: true, ref: raw + '/m010_head.png', prompt: edit('a 31-year-old man from Baltistan with warm tan weathered skin, short dark hair covering the full scalp with a natural low hairline (no baldness), dark eyes and a short full dark beard') },
  { id: 'face-m019', plain: true, ref: raw + '/m019_head.png', prompt: edit('a 20-year-old man from Hunza with fair rosy-tan skin, dark chestnut-brown hair and brows, hazel-brown eyes and a clean-shaven face') },
  { id: 'face-m026', plain: true, ref: raw + '/m026_head.png', prompt: edit('a 27-year-old man from Gilgit with light olive skin, black hair, strong dark brows, brown eyes and a neat black moustache with light stubble') },
  { id: 'face-m300', plain: true, ref: raw + '/m300_head.png', prompt: edit('a 23-year-old man from Baltistan with golden-brown skin, short thick wavy black hair painted across the entire scalp area, dark brown eyes and a thin beard along the jaw') },
  { id: 'face-m301', plain: true, ref: raw + '/m301_head.png', prompt: edit('a 26-year-old man from Skardu with warm light-tan skin, short black hair, thick dark brows, dark brown eyes and a short trimmed black beard') },
]
