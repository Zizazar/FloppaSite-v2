"""Bake the GUI view of Java item models into 48px inventory sprites."""
import numpy as np
from PIL import Image


def rotation(axis, degrees):
    a = np.deg2rad(degrees)
    c, s = np.cos(a), np.sin(a)
    matrix = np.array([[1, 0, 0], [0, c, -s], [0, s, c]])
    return np.roll(matrix, (axis, axis), axis=(0, 1))


def model(asset, path):
    result = {"textures": {}, "display": {}}
    while path and not path.startswith("builtin/"):
        node = asset("models/" + path)
        for key in ("textures", "display"):
            result[key] = {**node.get(key, {}), **result[key]}
        if "elements" in node:
            result.setdefault("elements", node["elements"])
        path = node.get("parent")
    return result


def resolve(node):
    # Default, idle stack in GUI context (no custom components or trim).
    while node["type"] not in ("model", "special"):
        if node["type"] == "select":
            node = next((c["model"] for c in node["cases"] if "gui" in c["when"]), node.get("fallback"))
        elif node["type"] == "condition":
            node = node["on_false"]
        elif node["type"] == "range_dispatch":
            node = node["entries"][0]["model"]
        else:
            raise ValueError(node["type"])
    return node


def tint(image, color):
    if color == -1:
        return image
    rgb = [(color >> shift) & 255 for shift in (16, 8, 0)]
    return Image.fromarray((np.asarray(image, dtype=np.uint16) * [*rgb, 255] // 255).astype("uint8"))


def render(asset, texture, key):
    node = resolve(asset("items/" + key)["model"])
    m = model(asset, node.get("base", node["model"]))
    colors = [t.get("value", t.get("default", 0x91bd59)) for t in node.get("tints", [])]

    def layer(name, index):
        while name.removeprefix("#") in m["textures"]:
            name = m["textures"][name.removeprefix("#")]
        image = texture(name)
        if image.height > image.width:
            image = image.crop((0, 0, image.width, image.width))
        return tint(image, colors[index]) if 0 <= index < len(colors) else image

    if node["type"] == "special":
        elements = special(node["model"], texture, key)
    elif "elements" in m:
        elements = m["elements"]
    else:
        image = Image.new("RGBA", (48, 48))
        for i in range(5):
            if f"layer{i}" in m["textures"]:
                image.alpha_composite(layer(f"#layer{i}", i).resize(image.size, Image.Resampling.NEAREST))
        return image

    display = m["display"].get("gui", {})
    x, y, z = display.get("rotation", [0, 0, 0])
    transform = rotation(0, x) @ rotation(1, y) @ rotation(2, z) @ np.diag(display.get("scale", [1]*3))
    offset = np.array(display.get("translation", [0]*3)) + [8, 8, 0]
    pixels = np.zeros((48, 48, 4), dtype="uint8")
    depth = np.full((48, 48), -np.inf)
    for element in elements:
        local = np.eye(3)
        origin = np.array([8, 8, 8])
        if "rotation" in element:
            rot = element["rotation"]
            origin = np.array(rot["origin"])
            axis = "xyz".index(rot["axis"])
            local = rotation(axis, rot["angle"])
            if rot.get("rescale"):
                local[:, [i for i in range(3) if i != axis]] /= np.cos(np.deg2rad(rot["angle"]))
        faces = element.get("quads") or block_faces(element["from"], element["to"])
        for side, face in element["faces"].items():
            p, q, r, default_uv = faces[side]
            xyz = (np.array([p, q, r]) - origin) @ local.T + origin - 8
            start, right, bottom = (xyz @ transform.T + offset) * [3, -3, 1] + [0, 48, 0]
            u, v = right - start, bottom - start
            normal = np.cross(u, v)
            if normal[2] < 1e-7:
                continue
            image = face.get("image")
            if image is None:
                image = layer(face["texture"], face.get("tintindex", -1))
            # Orthographic nearest-neighbour sampling at pixel centres.
            points = np.array([start, right, bottom, right+v])[:, :2]
            x0, y0 = np.maximum(0, np.floor(points.min(axis=0))).astype(int)
            x1, y1 = np.minimum(48, np.ceil(points.max(axis=0))).astype(int)
            if x1 <= x0 or y1 <= y0:
                continue
            iy, ix = np.mgrid[y0:y1, x0:x1]
            dx, dy = ix + .5 - start[0], iy + .5 - start[1]
            s = (dx*v[1] - dy*v[0]) / normal[2]
            t = (dy*u[0] - dx*u[1]) / normal[2]
            z = start[2] + s*u[2] + t*v[2]
            visible = (s >= 0) & (s < 1) & (t >= 0) & (t < 1) & (z >= depth[iy, ix] - 1e-5)
            for _ in range(face.get("rotation", 0)//90):
                s, t = t, 1-s
            l, top, h, low = face.get("uv", default_uv)
            tx = ((l+s*(h-l))*image.width/16).astype(int) % image.width
            ty = ((top+t*(low-top))*image.height/16).astype(int) % image.height
            rgba = np.asarray(image)[ty, tx].astype(float)
            visible &= rgba[:, :, 3] > 0
            direction = normal * [3, 3, 1]
            direction /= np.linalg.norm(direction)
            light = np.clip(.85 - .17*direction[0] - .23*direction[1], .5, 1)
            rgba[:, :, :3] *= light
            alpha = rgba[:, :, 3:4]/255
            prev = pixels[iy, ix].astype(float)
            out_alpha = alpha + (1-alpha)*prev[:, :, 3:4]/255
            rgba[:, :, :3] = prev[:, :, :3] + (rgba[:, :, :3]-prev[:, :, :3])*alpha/np.maximum(out_alpha, .001)
            rgba[:, :, 3:4] = out_alpha*255
            pixels[iy[visible], ix[visible]] = np.clip(rgba[visible], 0, 255)
            depth[iy[visible], ix[visible]] = z[visible]
    return Image.fromarray(pixels)


def block_faces(start, end):
    # Top left, top right, bottom left, and implicit UV rectangle.
    a, b, c = start
    d, e, f = end
    return {
        "south": ((a,e,f), (d,e,f), (a,b,f), (a,16-e,d,16-b)),
        "north": ((d,e,c), (a,e,c), (d,b,c), (16-d,16-e,16-a,16-b)),
        "west": ((a,e,c), (a,e,f), (a,b,c), (c,16-e,f,16-b)),
        "east": ((d,e,f), (d,e,c), (d,b,f), (16-f,16-e,16-c,16-b)),
        "up": ((a,e,c), (d,e,c), (a,e,f), (a,c,d,f)),
        "down": ((a,b,f), (d,b,f), (a,b,c), (a,16-f,d,16-c)),
    }


def entity_cube(sheet, uv, start, size, matrix, offset):
    """ModelPart.Cube: unwrap all six faces before applying the part pose."""
    w, h, d = size
    u, v = uv
    corners = np.array([[x, y, z] for z in (0, d) for x, y in ((0, 0), (w, 0), (w, h), (0, h))])
    vertices = (corners + start) @ matrix.T + offset
    regions = {
        "down": (4, 5, 0, (u+d, v, u+d+w, v+d)),
        "up": (3, 2, 7, (u+d+w, v+d, u+d+2*w, v)),
        "west": (4, 0, 7, (u, v+d, u+d, v+d+h)),
        "north": (0, 1, 3, (u+d, v+d, u+d+w, v+d+h)),
        "east": (1, 5, 2, (u+d+w, v+d, u+2*d+w, v+d+h)),
        "south": (5, 4, 6, (u+2*d+w, v+d, u+2*d+2*w, v+d+h)),
    }
    quads = {}
    for side, (a, b, c, rect) in regions.items():
        coords = np.array(rect) * 16 / [sheet.width, sheet.height, sheet.width, sheet.height]
        quads[side] = (vertices[a], vertices[b], vertices[c], coords)
    return {"quads": quads, "faces": {side: {"image": sheet} for side in quads}}


def bed(sheet):
    # BedRenderer.renderInHand always uses SOUTH. preparePose rotates around
    # the block centre, then lifts the mattress 9 px and shifts the foot -16 Z.
    pose = np.array([[-1, 0, 0], [0, 0, -1], [0, -1, 0]])
    layers = [
        (0, 0, [(6, 0, 0, 90), (18, -16, 0, 180)]),
        (-16, 22, [(0, 0, -16, 0), (12, -16, -16, 270)]),
    ]
    parts = []
    for shift, v, legs in layers:
        offset = (16, 9, 16 + shift)
        parts.append(entity_cube(sheet, (0, v), (0, 0, 0), (16, 16, 6), pose, offset))
        for leg_v, x, z, angle in legs:
            local = (rotation(2, angle) @ rotation(0, 90)).round()
            parts.append(entity_cube(sheet, (50, leg_v), (x, 6, z), (3, 3, 3), pose @ local, offset))
    return parts


def special(spec, texture, key):
    """Entity-rendered inventory items use cuboids from entity texture sheets."""
    kind = spec["type"]
    name = spec.get("texture")
    result = []

    def box(start, end, front, top=None, side=None, back=None):
        images = dict(south=front, north=back or front, up=top or front, down=top or front,
                      east=side or front, west=side or front)
        faces = {k: {"image": im, "uv": [0, 0, 16, 16]} for k, im in images.items()}
        result.append({"from": start, "to": end, "faces": faces})

    if kind == "chest":
        sheet = texture("entity/chest/" + name)
        box((1,0,1), (15,10,15), sheet.crop((14,33,28,43)), sheet.crop((14,19,28,33)))
        box((1,10,1), (15,14,15), sheet.crop((14,14,28,18)), sheet.crop((28,0,42,14)))
        box((7,8,15), (9,12,16), sheet.crop((1,1,3,5)))
    elif kind == "shulker_box":
        sheet = texture("entity/shulker/" + name)
        box((0,0,0), (16,8,16), sheet.crop((16,44,32,52)))
        box((0,4,0), (16,16,16), sheet.crop((16,16,32,28)), sheet.crop((16,0,32,16)))
    elif kind == "bed":
        return bed(texture("entity/bed/" + name))
    elif kind == "banner":
        sheet = texture("entity/banner_base")
        cloth = tint(sheet.crop((1,1,21,41)), int(BANNER[spec["color"]], 16))
        box((1,0,7), (15,28,8), cloth)
        box((0,27,7), (16,28,8), sheet.crop((1,43,21,45)))
    elif kind == "shield":
        sheet = texture("entity/shield_base_nopattern")
        box((0,-7,8), (12,15,9), sheet.crop((1,1,13,23)), side=sheet.crop((0,1,1,23)))
    elif kind == "conduit":
        box((5,5,5), (11,11,11), texture("entity/conduit/base").crop((6,6,12,12)))
    elif kind == "decorated_pot":
        sheet = texture("entity/decorated_pot/decorated_pot_base")
        box((1,0,1), (15,13,15), texture("entity/decorated_pot/decorated_pot_side"), sheet.crop((0,13,14,27)))
        box((4,13,4), (12,16,12), sheet.crop((0,10,8,13)), sheet.crop((0,0,8,8)))
    elif kind in ("head", "player_head"):
        who = spec.get("kind", "player")
        path = {"zombie": "zombie/zombie", "piglin": "piglin/piglin", "player": "player/wide/steve",
                "skeleton": "skeleton/skeleton", "wither_skeleton": "skeleton/wither_skeleton",
                "creeper": "creeper/creeper", "dragon": "enderdragon/dragon"}[who]
        sheet = texture("entity/" + path)
        if who == "dragon":
            box((3,0,3), (13,10,13), sheet.crop((128,46,144,62)), sheet.crop((128,30,144,46)))
            box((4,0,13), (12,5,20), sheet.crop((192,60,204,65)))
        elif who == "piglin":
            box((3,0,4), (13,8,12), sheet.crop((8,8,18,16)), sheet.crop((8,0,18,8)), sheet.crop((0,8,8,16)))
            box((6,0,12), (10,4,13), sheet.crop((32,1,36,5)))
        else:
            box((4,0,4), (12,8,12), sheet.crop((8,8,16,16)), sheet.crop((8,0,16,8)), sheet.crop((0,8,8,16)))
    else:
        raise ValueError(key)
    return result


BANNER = dict(white="f9fffe", orange="f9801d", magenta="c74ebd", light_blue="3ab3da",
              yellow="fed83d", lime="80c71f", pink="f38baa", gray="474f52", light_gray="9d9d97",
              cyan="169c9c", purple="8932b8", blue="3c44aa", brown="835432", green="5e7c16",
              red="b02e26", black="1d1d21")
