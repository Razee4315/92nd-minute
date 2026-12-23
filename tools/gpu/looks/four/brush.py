"""One FLUX.2 [klein] 4B per process, holding only the painter on the GPU.

The text model is as large as the painter and is needed for a moment per prompt, so it
waits in main memory. Two processes then fit on a 40 GB card side by side.
"""
import contextlib
import time

from common import *

MODEL, REVISION = 'black-forest-labs/FLUX.2-klein-4B', 'e7b7dc27f91deacad38e78976d1f2b499d76a294'
pipe = reader = None
said = {}


@contextlib.contextmanager
def alone():
    """Only one process at a time may bring its text model onto the card."""
    import fcntl
    with open(f'{ROOT}/reading.lock', 'w') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield


def words(prompt):
    import torch
    if prompt not in said:
        with alone(), torch.no_grad():
            reader.to('cuda')
            pipe.text_encoder = reader
            said[prompt] = pipe.encode_prompt(prompt, device=torch.device('cuda'))[0]
            pipe.text_encoder = None
            reader.to('cpu')
            torch.cuda.empty_cache()
    return said[prompt]


def brush(prompt, picture=None, size=(1024, 1024), seed=1):
    """One picture as float RGB. With `picture`, a repainting of it."""
    global pipe, reader
    import torch
    from PIL import Image
    if pipe is None:
        from diffusers import Flux2KleinPipeline
        began = time.time()
        pipe = Flux2KleinPipeline.from_pretrained(MODEL, revision=REVISION, torch_dtype=torch.bfloat16, use_safetensors=True)
        reader, pipe.text_encoder = pipe.text_encoder, None
        pipe.transformer.to('cuda')
        pipe.vae.to('cuda')
        pipe.set_progress_bar_config(disable=True)
        log(f'{MODEL} loaded in {time.time() - began:.0f} s')
    more = {}
    if picture is not None:
        more['image'] = Image.fromarray((np.clip(picture, 0, 1) * 255).astype(np.uint8)).resize(size, Image.LANCZOS)
    out = pipe(prompt=None, prompt_embeds=words(prompt), width=size[0], height=size[1], guidance_scale=1.0, num_inference_steps=4,
               generator=torch.Generator('cpu').manual_seed(seed), **more).images[0]
    return np.asarray(out.convert('RGB')).astype(np.float32) / 255
