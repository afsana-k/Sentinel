"""Image -> text: reads the words in a screenshot or photo so the phishing scanner can check them.

Uses the text reader built into Windows (see ocr_windows.ps1): free, offline, nothing leaves the laptop.
"""
import json
import os
import re
import subprocess

import numpy as np
from PIL import Image, ImageOps, ImageStat

SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "ocr_windows.ps1")
GAP = 0.15  # smallest space between two words, compared with the height of the line
MAX_SIDE = 9000  # Windows reads pictures up to 10,000 pixels a side
MAX_SECTIONS = 10


class NoReader(Exception):
    pass


class TooLong(Exception):
    pass


def prepare(src, folder):
    """Bigger, dark-on-light, high-contrast pictures are read much more accurately.
    Very tall screenshots are cut into sections (at an empty row, never through a line of text)."""
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im).convert("L")
    if ImageStat.Stat(im).median[0] < 110:  # dark mode: turn into dark text on a light page
        im = ImageOps.invert(im)
    im = ImageOps.autocontrast(im, cutoff=1)
    scale = min(3.0, max(1.0, 2600 / im.width), MAX_SIDE / im.width)
    section = int(MAX_SIDE / scale)
    rows = np.asarray(im)
    busy = rows.max(axis=1).astype(int) - rows.min(axis=1)  # 0 = nothing on this row
    top, files = 0, []
    while top < im.height:
        end = min(im.height, top + section)
        if end < im.height:
            start = top + int(section * 0.8)
            quiet = np.flatnonzero(busy[start:end] <= busy[start:end].min() + 4)
            end = start + int(quiet[-1]) + 1
        if len(files) == MAX_SECTIONS:
            raise TooLong()
        part = im.crop((0, top, im.width, end))
        if scale != 1:
            part = part.resize((max(40, round(part.width * scale)), max(40, round(part.height * scale))), Image.LANCZOS)
        files.append(os.path.join(folder, f"ocr{len(files)}.png"))
        ImageOps.expand(part, border=40, fill=255).save(files[-1], "PNG")
        top = end
    return files


def tidy(text):
    """Close the gaps the reader leaves inside links and email addresses."""
    text = re.sub(r"\b(https?)\s*[:;]\s*/\s*/\s*", r"\1://", text, flags=re.I)
    text = re.sub(r"(?<=\w)\s*@\s*(?=[\w-]+\.\w)", "@", text)
    return text


def join_words(line):
    """The reader sometimes splits a link or number in two. Only a real gap in the picture counts as a space."""
    text, end = "", None
    for w in line["words"]:
        if end is not None and w["x"] - end > GAP * line["h"]:
            text += " "
        text += w["t"]
        end = w["x"] + w["w"]
    return text


def layout(lines):
    """Put the lines in reading order, with an empty line where the picture has a clear gap."""
    lines = sorted(({**l, "text": join_words(l)} for l in lines), key=lambda l: l["y"])
    rows = []
    for l in lines:
        if rows and abs(l["y"] - rows[-1][0]["y"]) < 0.5 * max(l["h"], rows[-1][0]["h"]):
            rows[-1].append(l)
        else:
            rows.append([l])
    out, bottom = [], None
    for row in rows:
        if bottom is not None and row[0]["y"] - bottom > 1.1 * row[0]["h"]:
            out.append("")
        out.append(tidy("  ".join(l["text"].strip() for l in sorted(row, key=lambda l: l["x"]))))
        bottom = max(l["y"] + l["h"] for l in row)
    return "\n".join(out).strip()


def read_section(path):
    r = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
                        "-File", SCRIPT, "-Path", os.path.abspath(path)],
                       capture_output=True, timeout=60, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if r.returncode != 0:
        raise NoReader(r.stderr.decode("utf-8", "replace")[:300])
    found = json.loads(r.stdout.decode("utf-8-sig")).get("lines") or []
    return layout([found] if isinstance(found, dict) else found)


def read(src, folder):
    """Text found in the picture `src` ("" when there is none). `folder` is for the temporary copies."""
    if os.name != "nt":
        raise NoReader("Reading text from pictures needs Windows.")
    return "\n".join(t for t in map(read_section, prepare(src, folder)) if t)
