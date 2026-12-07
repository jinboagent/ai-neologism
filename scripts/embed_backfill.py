# -*- coding: utf-8 -*-
"""R4 minimal slice: embed the forge-demo playable pool into a sidecar JSON.

Isolation contract (owner directive): this script NEVER writes a database.
It reads the demo snapshot (game/forge-demo/data.js — itself a read-only DB
export) and writes `data/word-embeddings.en.<model>.json`:
  { model, dims, count, created, vectors: { clean_word: b64float32 } }

Embed text per R4 spec, in the entry's own language:
  "{word}: {definition}. {explanation}. {why_this_word}"

Two engines:
  fastembed (default) — LOCAL ONNX model BAAI/bge-small-en-v1.5 (384 dims),
      zero API calls, zero cost. Chosen 2026-11-19: bigmodel account has no
      balance for the paid embedding-3 model (HTTP 429 余额不足), and the
      owner's local-first posture prefers on-device compute anyway.
  api — bigmodel embedding-3 (PAID; requires account top-up). Kept for the
      future site-side R4 completion where the query side runs on Vercel.

Vectors are L2-normalized (cosine == dot product). Iron rule: the query side
must use the SAME model recorded in the sidecar.

Usage: python -I scripts/embed_backfill.py [--engine fastembed|api]
          [--limit N] [--dry-run] [--batch 16]
"""
import argparse
import base64
import io
import json
import re
import struct
import sys
import time
import urllib.error
import urllib.request
from datetime import date
from pathlib import Path

sys.stdout = io.TextIOWrapper(sys.stdout.buffer, encoding="utf-8")
ROOT = Path(__file__).resolve().parent.parent
SNAPSHOT = ROOT.parent / "game" / "forge-demo" / "data.js"
MODEL = "embedding-3"
LOCAL_MODEL = "BAAI/bge-small-en-v1.5"


def load_env():
    env = {}
    txt = (ROOT / ".env.local").read_text(encoding="utf-8")
    for m in re.finditer(r"^([A-Z_]+)\s*=\s*(.+)$", txt, re.M):
        env[m.group(1)] = m.group(2).strip()
    return env


def normalize(vec):
    s = sum(x * x for x in vec) ** 0.5 or 1.0
    return [x / s for x in vec]


def call_embeddings(base, key, texts):
    body = {"model": MODEL, "input": texts}
    req = urllib.request.Request(
        base.rstrip("/") + "/embeddings",
        data=json.dumps(body).encode("utf-8"),
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
        method="POST",
    )
    last = None
    for attempt in range(5):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                out = json.loads(r.read().decode("utf-8"))
            arr = [None] * len(texts)
            for item in out["data"]:
                arr[item.get("index", 0)] = item["embedding"]
            if any(v is None for v in arr):
                raise ValueError("missing embedding in response")
            return arr
        except urllib.error.HTTPError as e:
            last = f"HTTP {e.code}: {e.read().decode('utf-8', 'ignore')[:200]}"
            if e.code in (429, 500, 502, 503, 529):
                time.sleep(2 ** attempt)
                continue
            raise RuntimeError(f"embeddings API {last}")
        except urllib.error.URLError as e:
            last = f"URLError {e}"
            time.sleep(2 ** attempt)
    raise RuntimeError(f"embeddings API failed after retries: {last}")


def embed_local(texts):
    from fastembed import TextEmbedding  # 惰性导入：模型首次使用时下载 ~90MB
    model = TextEmbedding(model_name=LOCAL_MODEL)
    out = []
    for vec in model.embed(texts):
        out.append(list(vec))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--engine", choices=["fastembed", "api"], default="fastembed")
    ap.add_argument("--limit", type=int, default=0, help="只嵌前 N 词（冒烟用）")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--batch", type=int, default=16)
    args = ap.parse_args()

    base, key = "", ""
    if args.engine == "api":
        env = load_env()
        base, key = env["AI_BASE_URL"], env["AI_API_KEY"]
        print(f"engine: api  base: {base}  key: ***len{len(key)}  model: {MODEL}")
    else:
        print(f"engine: fastembed (local)  model: {LOCAL_MODEL}")

    txt = SNAPSHOT.read_text(encoding="utf-8")
    data = json.loads(re.search(r"var FORGE_DATA = (.*);", txt, re.S).group(1))
    words = data["words"]
    if args.limit:
        words = words[: args.limit]

    def embed_text(w):
        parts = [w["w"], w.get("d", ""), w.get("e", ""), w.get("y", "")]
        return re.sub(r"\s+", " ", ". ".join(p for p in parts if p)).strip()

    if args.dry_run:
        for w in words[:3]:
            print("---", embed_text(w)[:160])
        print(f"dry-run: {len(words)} 词待嵌，未调用 API")
        return

    vectors, dims, done = {}, 0, 0
    t0 = time.time()
    if args.engine == "fastembed":
        # 本地引擎：一次算完（ONNX CPU，1083 词约 1-3 分钟）
        texts = [embed_text(w) for w in words]
        for i, (w, vec) in enumerate(zip(words, embed_local(texts))):
            v = normalize(vec)
            dims = len(v)
            b64 = base64.b64encode(struct.pack(f"<{len(v)}f", *v)).decode()
            vectors[re.sub(r"[^a-z]", "", w["w"].lower())] = b64
            done += 1
            if done % 200 == 0:
                print(f"  embedded {done}/{len(words)}  ({time.time()-t0:.0f}s)")
    else:
        batch = []
        for i, w in enumerate(words):
            batch.append((w, embed_text(w)))
            if len(batch) == args.batch or i == len(words) - 1:
                arr = call_embeddings(base, key, [t for _, t in batch])
                for (w, _), vec in zip(batch, arr):
                    v = normalize(vec)
                    dims = len(v)
                    b64 = base64.b64encode(struct.pack(f"<{len(v)}f", *v)).decode()
                    vectors[re.sub(r"[^a-z]", "", w["w"].lower())] = b64
                done += len(batch)
                print(f"  embedded {done}/{len(words)}  ({time.time()-t0:.0f}s)")
                batch = []
            time.sleep(0.15)  # 温和限速

    sidecar = {
        "model": MODEL if args.engine == "api" else LOCAL_MODEL,
        "engine": args.engine,
        "dims": dims,
        "count": len(vectors),
        "created": date.today().isoformat(),
        "vectors": vectors,
    }
    out = ROOT / "data" / f"word-embeddings.en.{sidecar['model'].replace('/', '__')}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(sidecar, ensure_ascii=False), encoding="utf-8")
    print(f"wrote {out}  words: {len(vectors)}  dims: {dims}")


if __name__ == "__main__":
    main()
