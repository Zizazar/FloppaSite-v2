"""python scripts/crafting.py <PrismLauncher> <item_components.json>

Requires Pillow, numpy, fonttools[woff]. Java 1.21.8 client + vanilla item report:
https://raw.githubusercontent.com/misode/mcmeta/1.21.8-summary/item_components/data.json
"""
import json
import sys
from functools import lru_cache
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from PIL import Image

from inventory_models import render

prism, data = map(Path, sys.argv[1:])
out = Path(__file__).resolve().parents[1] / "public/craft"
out.mkdir(exist_ok=True)
jar = ZipFile(prism / "libraries/com/mojang/minecraft/1.21.8/minecraft-1.21.8-client.jar")
assets = prism / "assets"
digest = json.loads((assets / "indexes/26.json").read_bytes())["objects"]["minecraft/lang/ru_ru.json"]["hash"]
ru = json.loads((assets / "objects" / digest[:2] / digest).read_bytes())
items = json.loads(data.read_text(encoding="utf8").replace("minecraft:", ""))


def read(path):
    return json.loads(jar.read(f"data/minecraft/{path}.json").decode().replace("minecraft:", ""))


tags = {}


def expand(value):
    if isinstance(value, list):
        return list(dict.fromkeys(i for v in value for i in expand(v)))
    if not value.startswith("#"):
        return [value]
    if value not in tags:
        tags[value] = expand(read("tags/item/" + value[1:])["values"])
    return tags[value]


recipes = []
special = []
for path in sorted(jar.namelist()):
    if not path.startswith("data/minecraft/recipe/"):
        continue
    name = Path(path).stem
    r = read("recipe/" + name)
    if not r["type"].startswith("crafting_"):
        continue
    width = 0
    if "pattern" in r:
        pattern = r["pattern"]
        left = min(len(row) - len(row.lstrip()) for row in pattern)
        right = max(len(row.rstrip()) for row in pattern)
        width = right - left
        inputs = [r["key"].get(c, "") for row in pattern for c in row[left:right]]
    elif "ingredients" in r:
        inputs = r["ingredients"]
    elif "material" in r:
        inputs = [r["input"], r["material"]]
    else:
        special.append(name)
        continue
    for value in inputs:
        expand(value)
    result = r["result"]
    recipes.append(dict(name=name, width=width, inputs=inputs, id=result["id"], count=result.get("count", 1)))

for key in ("dyeable", "banners", "decorated_pot_ingredients"):
    expand("#" + key)

def attributes(entry):
    lines = []
    for attr in entry["attribute_modifiers"]:
        stat = attr["type"]
        if not attr["amount"] or attr.get("display", {}).get("type") == "hidden":
            continue
        if not lines:
            lines.append(ru["item.modifiers." + attr["slot"]])
        label = ru["attribute.name." + stat]
        amount = attr["amount"]
        if stat in ("attack_damage", "attack_speed"):
            amount += 1 if stat == "attack_damage" else 4
            lines.append(f"§2 {label}: {amount:g}")
        else:
            if stat == "knockback_resistance":
                amount *= 10
            lines.append(f"§9{amount:+g} {label}")
    return lines


catalog = {}
for i, (key, entry) in enumerate(items.items()):
    title = ru[entry["item_name"]["translate"]]
    item = dict(title=title, max=entry["max_stack_size"], index=i)
    if entry["rarity"] != "common":
        item["rarity"] = entry["rarity"]
    if entry.get("max_damage"):
        item["durable"] = True
    if lines := attributes(entry):
        item["attributes"] = lines
    catalog[key] = item
assert all(r["id"] in catalog and all(not v or v in catalog for x in r["inputs"] for v in expand(x)) for r in recipes)
(out / "data.json").write_text(json.dumps(dict(items=catalog, recipes=recipes, tags=tags, special=special),
                                         ensure_ascii=False, separators=(",", ":")), encoding="utf8")


@lru_cache(None)
def asset(path):
    return json.loads(jar.read(f"assets/minecraft/{path}.json").decode().replace("minecraft:", ""))


@lru_cache(None)
def texture(path):
    return Image.open(BytesIO(jar.read(f"assets/minecraft/textures/{path}.png"))).convert("RGBA")


def bitmap_font():
    # Preserve bitmap advances and baseline at every browser scale.
    glyphs = {".notdef": TTGlyphPen(None).glyph(), "space": TTGlyphPen(None).glyph()}
    metrics = {k: (400, 0) for k in glyphs}
    cmap = {32: "space", 160: "space"}
    for provider in asset("font/include/default")["providers"]:
        bitmap = texture(provider["file"][:-4]).getchannel("A")
        rows = provider["chars"]
        w, h = bitmap.width // len(rows[0]), bitmap.height // len(rows)
        unit = 100 * provider.get("height", 8) // h
        for j, row in enumerate(rows):
            for i, char in enumerate(row):
                if not ord(char) or ord(char) in cmap:
                    continue
                tile = bitmap.crop((i*w, j*h, i*w+w, j*h+h))
                bounds = tile.getbbox()
                if not bounds:
                    continue
                pen = TTGlyphPen(None)
                for y, pixels in enumerate(np.asarray(tile)):
                    top = provider["ascent"] * 100 - y*unit
                    edges = np.flatnonzero(np.diff(np.r_[False, pixels > 0, False]))
                    for a, b in edges.reshape(-1, 2).tolist():
                        pen.moveTo((a*unit, top))
                        pen.lineTo((b*unit, top))
                        pen.lineTo((b*unit, top-unit))
                        pen.lineTo((a*unit, top-unit))
                        pen.closePath()
                name = f"uni{ord(char):04X}"
                cmap[ord(char)] = name
                glyphs[name] = pen.glyph()
                metrics[name] = ((bounds[2]*unit + 50)//100*100 + 100, bounds[0]*unit)
    builder = FontBuilder(800, isTTF=True)
    builder.setupGlyphOrder(list(glyphs))
    builder.setupCharacterMap(cmap)
    builder.setupGlyf(glyphs)
    builder.setupHorizontalMetrics(metrics)
    builder.setupHorizontalHeader(ascent=700, descent=-100)
    builder.setupNameTable({"familyName": "Craft Bitmap", "styleName": "Regular"})
    builder.setupOS2(sTypoAscender=700, sTypoDescender=-100, usWinAscent=700, usWinDescent=100)
    builder.setupPost()
    builder.font.flavor = "woff2"
    builder.save(out / "bitmap.woff2")
    missing = set("".join(s["title"] for s in catalog.values())) - set(map(chr, cmap))
    assert not missing, missing


bitmap_font()
texture("gui/container/crafting_table").crop((0, 0, 176, 166)).save(out / "table.png")
atlas = Image.new("RGBA", (48*40, 48*((len(items)+39)//40)))
for key, entry in catalog.items():
    if key == "air":
        continue
    icon = render(asset, texture, key)
    assert icon.getbbox(), key
    i = entry["index"]
    atlas.paste(icon, (48*(i % 40), 48*(i // 40)))
    if key == "crafting_table":
        icon.resize((96, 96), Image.Resampling.NEAREST).save(out / "logo.png")
atlas.save(out / "atlas.webp", lossless=True)
