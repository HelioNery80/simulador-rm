#!/usr/bin/env python3
"""Extrai as imagens de TC do app "Posicionamento em TC" e gera o catalogo
do app "Simulador TC".

Entrada (somente leitura): /home/claude/posicionamento-rm/tc/index.html
Saidas: /home/claude/simulador-rm/tc/data/<regionId>/...
        /home/claude/simulador-rm/tc/data/catalog.json
"""
import base64
import io
import json
import os
import sys

from PIL import Image

SRC = "/home/claude/posicionamento-rm/tc/index.html"
OUT = "/home/claude/simulador-rm/tc/data"

REGION_ORDER = ["cranio", "face", "pescoco", "cervical", "ombro", "toracica",
                "tap", "lombar", "punho", "joelho", "pe", "corpo"]


def load_const(text, name):
    """Retorna o objeto JSON da constante `const NAME=...;`."""
    key = "const %s=" % name
    i = text.index(key)
    j = text.index("};\n", i)
    return json.loads(text[i + len(key):j + 1])


def decode_data_url(src):
    head, _, payload = src.partition("base64,")
    if not payload:
        raise ValueError("src sem base64")
    return base64.b64decode(payload)


def to_jpeg(raw, dest):
    """Grava `raw` como JPEG em `dest`. Retorna (w, h) da imagem."""
    im = Image.open(io.BytesIO(raw))
    im.load()
    w, h = im.size
    if im.format == "JPEG" and im.mode in ("RGB", "L"):
        with open(dest, "wb") as f:
            f.write(raw)
        return w, h
    if im.mode == "L":
        out = im
    elif im.mode in ("RGB",):
        out = im
    else:
        out = im.convert("RGB")
    out.save(dest, "JPEG", quality=90)
    return w, h


def is_contrast(*texts):
    return any("com contraste" in (t or "").lower() for t in texts)


def main():
    with open(SRC, "r", encoding="utf-8") as f:
        text = f.read()

    atlas = load_const(text, "ATLAS")
    real = load_const(text, "REAL")

    os.makedirs(OUT, exist_ok=True)
    counts = {}
    total_files = 0

    def write_image(region_dir, rel_name, src):
        nonlocal total_files
        raw = decode_data_url(src)
        dest = os.path.join(region_dir, rel_name)
        w, h = to_jpeg(raw, dest)
        total_files += 1
        return w, h

    def scout_entry(region_id, region_dir, scout):
        write_image(region_dir, "scout.jpg", scout["src"])
        return {"file": "data/%s/scout.jpg" % region_id,
                "w": scout["w"], "h": scout["h"]}

    def img_entries(region_id, region_dir, phase_id, imgs):
        out = []
        for n, item in enumerate(imgs):
            rel = "%s_%02d.jpg" % (phase_id, n)
            w, h = write_image(region_dir, rel, item["src"])
            entry = {"file": "data/%s/%s" % (region_id, rel), "y": item["y"]}
            for k in ("t", "st", "lv", "tip"):
                if k in item:
                    entry[k] = item[k]
            entry["w"] = w
            entry["h"] = h
            out.append(entry)
        return out

    regions = []
    all_ids = [r for r in REGION_ORDER if r in atlas and r != "tap"]
    # Regioes do ATLAS que nao estejam na ordem fixa entram no fim.
    extra = [r for r in atlas if r not in REGION_ORDER]
    if extra:
        print("AVISO: regioes fora da ordem fixa:", extra, file=sys.stderr)
        all_ids += extra

    final_order = []
    for rid in REGION_ORDER:
        if rid == "tap":
            final_order.append("tap")
        elif rid in all_ids:
            final_order.append(rid)
    final_order += [r for r in all_ids if r not in final_order]

    for rid in final_order:
        if rid == "tap":
            continue
        reg = atlas[rid]
        rdir = os.path.join(OUT, rid)
        os.makedirs(rdir, exist_ok=True)
        phase_nome = "Axial (referência)"
        imgs = img_entries(rid, rdir, "atlas", reg["imgs"])
        contrast = is_contrast(reg.get("sub"), phase_nome)
        regions.append({
            "id": rid,
            "nome": reg["nome"],
            "sub": reg["sub"],
            "scout": scout_entry(rid, rdir, reg["scout"]),
            "exams": reg.get("exams", {}),
            "phases": [{"id": "atlas", "nome": phase_nome,
                        "contrast": contrast, "imgs": imgs}],
        })
        counts[rid] = len(imgs)

    if "tap" in REGION_ORDER:
        rdir = os.path.join(OUT, "tap")
        os.makedirs(rdir, exist_ok=True)
        s2, s1 = real["s2"], real["s1"]
        scout = scout_entry("tap", rdir, real["scout"])
        phases = []
        for pid, nome, ph in (("s2", "Sem contraste", s2),
                              ("s1", "Com contraste IV", s1)):
            imgs = img_entries("tap", rdir, pid, ph["imgs"])
            phases.append({"id": pid, "nome": nome,
                           "contrast": is_contrast(s2["sub"], nome),
                           "imgs": imgs})
            counts["tap/" + pid] = len(imgs)
        regions_tap = {
            "id": "tap",
            "nome": "Tórax · Abdome · Pelve",
            "sub": s2["sub"],
            "scout": scout,
            "exams": {},
            "phases": phases,
        }
        idx = final_order.index("tap")
        regions.insert(idx, regions_tap)

    catalog = {"version": 1, "regions": regions}
    with open(os.path.join(OUT, "catalog.json"), "w", encoding="utf-8") as f:
        json.dump(catalog, f, ensure_ascii=False, indent=1)

    print("Arquivos de imagem gerados:", total_files)
    for k, v in counts.items():
        print("  %s: %d" % (k, v))
    print("Regioes no catalogo:", [r["id"] for r in regions])


if __name__ == "__main__":
    main()
