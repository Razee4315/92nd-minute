"""The one stage that needs the token: turn every prompt into numbers, once.

The token arrives in this process's environment from Colab Secrets and is neither printed nor saved.
"""
import os
import subprocess
import sys

import numpy as np

from clips import clips
from common import load, save, settings
from stage_generate import prompts


def main():
    cfg = settings()
    path = f"{cfg['out']}/embeddings.npz"
    want = sorted({p for c in clips for p in prompts(c)})
    old = load(path) if os.path.exists(path) else dict(text=np.array([]), vector=np.zeros((0, 4096), np.float32))
    have = {str(t): v for t, v in zip(old["text"], old["vector"])}
    todo = [p for p in want if p not in have]
    if not todo:
        return print(f"All {len(want)} prompts are already saved. The token is not needed any more.")
    if sys.argv[1:] == ["encode"]:
        return encode(cfg, path, have, todo)
    token = os.environ.pop("HF_TOKEN", "")
    if not token:
        return print("No token given. Clips are still made from key poses and captures without it.")
    from huggingface_hub import snapshot_download
    base = "meta-llama/Meta-Llama-3-8B-Instruct"
    try:
        snapshot_download(base, token=token, allow_patterns=["*.json", "*.safetensors", "LICENSE", "USE_POLICY.md"], ignore_patterns=["original/*"])
    except Exception as e:
        # Hugging Face's message can hold a request address, so only its kind is shown.
        return print(f"Llama 3 could not be fetched ({type(e).__name__}). Has access been granted on huggingface.co/{base}, "
                     "and may the token read gated repositories?")
    # Encode in a fresh process that never sees the token and never goes online.
    env = {k: v for k, v in os.environ.items() if k != "HF_TOKEN"}
    subprocess.run([sys.executable, __file__, "encode"], env={**env, "HF_HUB_OFFLINE": "1"}, check=True)


def encode(cfg, path, have, todo):
    from kimodo.model.llm2vec.llm2vec_wrapper import LLM2VecEncoder
    adapters = f"{cfg['models']}/McGill-NLP/LLM2Vec-Meta-Llama-3-8B-Instruct-mntp"
    encoder = LLM2VecEncoder(adapters, adapters + "-supervised", "float32" if cfg["big_card"] else "bfloat16", 4096)
    from kimodo.sanitize import sanitize_texts
    for i, p in enumerate(todo):
        v, _ = encoder(sanitize_texts([p]))
        have[p] = v[0, 0].float().cpu().numpy()
    save(path, text=np.array(list(have)), vector=np.stack(list(have.values())).astype(np.float32))
    print(f"{len(todo)} prompts encoded and saved to {path}. Later runs do not need the token.")


if __name__ == "__main__":
    main()
