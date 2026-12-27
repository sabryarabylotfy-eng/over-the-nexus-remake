"""Run the character pipeline over the whole set the ROM holds.

For every character model in RPG3D this does what was done by hand for the
protagonist, once:

    .lznsbmd -> decompressed NSBMD -> apicula -> glTF -> the game's own skeleton
    applied, parts joined at the joints the game joins them -> one mesh the
    browser can draw -> textures upscaled 4x with the same model the map's
    textures went through -> a normal map made from each upscaled texture.

Nothing is added to a mesh, no pose is invented, and a disc is left off: the
disc models carry no texture at all in the ROM, and what the game does with them
is still unanswered.

    python3 tools/map/batch_characters.py --out app/public/map/chars
    python3 tools/map/batch_characters.py --upscale --only player01,npc07

Every model it cannot process is listed with the reason, so nothing disappears
quietly.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import assemble_char

ROM = "/tmp/romex/Data_arc_pac/RPG3D"
WORK = "/tmp/charbatch"
APICULA = "/tmp/apicula/target/release/apicula"
LZ_HELPER = "/workspace/ygopro/remake/tools"

# The models that are characters, and the models that are parts of one character.
SINGLE = [
    re.compile(r"^npc\d+$"),                       # one-mesh townsfolk and story cast
    re.compile(r"^dw\d+.*npc\d+$"),                # Duel Runner riders
    re.compile(r"^pc[mf][bfh].*$"),                # build-your-own-character parts
]
ASSEMBLED = {
    "player01": ["player01_body", "player01_head", "player01_face"],
    "npc02": ["npc02_body", "npc02_head", "npc02_face"],
}
# Parts that are never drawn on their own, and why.
SKIP_REASON = {
    "disc": "the disc has no texture in the ROM and the game's use of it is unanswered",
}


def character_list():
    names = []
    for f in sorted(os.listdir(ROM)):
        if not f.endswith(".lznsbmd"):
            continue
        names.append(f[: -len(".lznsbmd")])
    # the protagonist has no model file of his own: he is four parts and is built
    # under the name the game calls him
    names.append("player01")
    return names


def classify(name):
    """('single', [name]) | ('assembled', parts) | ('skip', reason)"""
    for key, parts in ASSEMBLED.items():
        if name == key:
            return "assembled", parts
        if name in parts:
            # the parts are built once, under the character's own name; the part
            # files themselves are not separate characters
            return "skip", "part of %s, assembled under that name" % key
    if name.endswith("_disc"):
        return "skip", SKIP_REASON["disc"]
    for rx in SINGLE:
        if rx.match(name):
            return "single", [name]
    return "skip", "not a character model"


def decompress(name):
    dst = os.path.join(WORK, name + ".nsbmd")
    if os.path.exists(dst):
        return dst
    sys.path.insert(0, LZ_HELPER)
    import lz
    raw = open(os.path.join(ROM, name + ".lznsbmd"), "rb").read()
    open(dst, "wb").write(lz.decompress(raw))
    return dst


def convert(name):
    out = os.path.join(WORK, "glb", name)
    glb = os.path.join(out, name + ".glb")
    if os.path.exists(glb):
        return glb
    os.makedirs(out, exist_ok=True)
    src = decompress(name)
    r = subprocess.run([APICULA, "convert", src, "-o", out, "-f", "glb", "--overwrite"],
                       capture_output=True, text=True)
    if not os.path.exists(glb):
        # apicula names its output after the model inside the file, which is not
        # always the file name - a rider called dw01_5ds_npc205 writes npc205.glb.
        # Take whatever glb it wrote rather than failing over the name.
        made = [f for f in os.listdir(out) if f.endswith(".glb")]
        if made:
            return os.path.join(out, made[0])
        raise RuntimeError("apicula produced no glb: " + (r.stderr or r.stdout).strip()[:200])
    return glb


# The standing pose the protagonist already wears: his arms come down from the
# bind pose by turning the game's own arm joints. Every character in this ROM
# shares that skeleton, so every character gets the same four turns - no pose is
# invented per model, and a rig without one of these joints keeps its own pose
# for that joint and says so.
POSE = ["armL1:z:-62", "armR1:z:62", "armL2:z:-8", "armR2:z:8"]


def build(name, outroot, pose=False):
    kind, parts = classify(name)
    if kind == "skip":
        return "skip", parts
    outdir = os.path.join(outroot, name)
    os.makedirs(outdir, exist_ok=True)
    glbs = [convert(p) for p in parts]
    args = [outdir, name, "--body", glbs[0]]
    if pose:
        for r in POSE:
            args += ["--rot", r]
    for g, p in zip(glbs[1:], parts[1:]):
        # every extra part goes on the body's neck joint, which is where the game
        # joins a head and a face
        args += ["--part", g + ":neck"]
    assemble_char.main(args)
    return "ok", None


def upscale(name, outroot):
    """The character's own textures, 4x, with a normal map from each."""
    outdir = os.path.join(outroot, name)
    tex = os.path.join(outdir, "tex")
    if not os.path.isdir(tex):
        return "no textures"
    hd = os.path.join(outdir, "tex-hd")
    nrm = os.path.join(outdir, "texn")
    os.makedirs(hd, exist_ok=True)
    os.makedirs(nrm, exist_ok=True)
    todo = [f for f in os.listdir(tex) if f.lower().endswith(".png")]
    if all(os.path.exists(os.path.join(hd, f)) for f in todo):
        return "already done"
    here = os.path.dirname(os.path.abspath(__file__))
    subprocess.run([sys.executable, os.path.join(here, "upscale_textures.py"), tex, hd],
                   capture_output=True, text=True)
    for f in os.listdir(hd):
        if f.endswith("-n.png"):
            shutil.copyfile(os.path.join(hd, f), os.path.join(nrm, f))
    return "upscaled"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="app/public/map/chars")
    ap.add_argument("--upscale", action="store_true", help="also upscale the textures")
    ap.add_argument("--only", default="", help="comma separated model names")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--pose", action="store_true",
                    help="apply the protagonist's standing pose to every character")
    args = ap.parse_args()

    os.makedirs(WORK, exist_ok=True)
    os.makedirs(args.out, exist_ok=True)

    only = [n.strip() for n in args.only.split(",") if n.strip()]
    names = only or character_list()
    if args.limit:
        names = names[: args.limit]

    ok, skipped, failed = [], [], []
    t0 = time.time()
    for i, name in enumerate(names, 1):
        try:
            status, why = build(name, args.out, args.pose)
        except Exception as e:
            failed.append((name, str(e)[:200]))
            print("%3d/%d  %-24s FAILED %s" % (i, len(names), name, str(e)[:120]), flush=True)
            continue
        if status == "skip":
            skipped.append((name, why))
            continue
        ok.append(name)
        note = ""
        if args.upscale:
            try:
                note = " " + upscale(name, args.out)
            except Exception as e:
                note = " upscale failed: " + str(e)[:80]
        print("%3d/%d  %-24s ok%s" % (i, len(names), name, note), flush=True)

    report = {
        "models_in": len(names),
        "models_out": len(ok),
        "skipped": skipped,
        "failed": failed,
        "seconds": round(time.time() - t0, 1),
        "built": ok,
    }
    with open(os.path.join(args.out, "..", "characters-report.json"), "w") as f:
        json.dump(report, f, indent=1)
    print("\nin %d, out %d, skipped %d, failed %d, %.1fs"
          % (len(names), len(ok), len(skipped), len(failed), time.time() - t0))
    if failed:
        print("failed:")
        for n, e in failed:
            print("  %-24s %s" % (n, e))


if __name__ == "__main__":
    main()
