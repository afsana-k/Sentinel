"""Sentinel File Converter: turns almost any file into a format Sentinel can scan.

POST /convert  (multipart: file, target = image | video | audio | text)
  image <- any picture (JPG, PNG, WEBP, BMP, TIFF, GIF, HEIC/HEIF, AVIF...) or a video (middle frame)
  video <- any video (MKV, AVI, MOV, WEBM, FLV, WMV, 3GP, MPEG, TS, M4V, GIF...) -> MP4 (H.264 + AAC)
  audio <- any audio (OPUS, OGG, AMR, AAC, M4A, WMA, FLAC, WhatsApp .mpeg...) or a video's sound -> WAV 16 kHz mono
  text  <- an email or document (EML, Outlook MSG, PDF, HTML, TXT, DOCX) -> plain text for the phishing scanner,
           or the words in a picture, such as a screenshot of an email or message (see image_text.py)
Returns the converted file. Nothing is stored: temporary files are deleted straight away.
"""
import base64
import html as html_lib
import io
import os
import re
import shutil
import subprocess
import tempfile
import zipfile
from email import message_from_bytes, policy

from flask import Blueprint, jsonify, request, send_file
from PIL import Image, ImageOps

import image_text
import sender_check

bp = Blueprint("converter", __name__)

FFMPEG = shutil.which("ffmpeg") or "ffmpeg"
FFPROBE = shutil.which("ffprobe") or "ffprobe"

IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff", ".gif", ".heic", ".heif", ".avif", ".jfif", ".ico"}
VIDEO_EXT = {".mp4", ".mkv", ".avi", ".mov", ".webm", ".flv", ".wmv", ".3gp", ".mpg", ".ts", ".mts", ".m2ts", ".m4v", ".ogv", ".vob"}
AUDIO_EXT = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".oga", ".opus", ".amr", ".flac", ".wma", ".aiff", ".aif", ".mpga", ".caf", ".ac3"}
TEXT_EXT = {".eml", ".msg", ".pdf", ".txt", ".html", ".htm", ".docx", ".text"}

# what each target can be made from
ALLOWED = {
    "image": {"image", "video"},
    "video": {"video", "image"},   # image only when it is an animated GIF
    "audio": {"audio", "video"},
    "text": {"text", "image"},
}
OUT = {
    "image": (".jpg", "image/jpeg"),
    "video": (".mp4", "video/mp4"),
    "audio": (".wav", "audio/wav"),
    "text": (".txt", "text/plain; charset=utf-8"),
}


class ConvertError(Exception):
    pass


def kind_of(filename, mimetype=""):
    ext = os.path.splitext(filename or "")[1].lower()
    if ext == ".mpeg":  # WhatsApp audio exports use .mpeg for MP3 sound
        return "audio" if (mimetype or "").startswith("audio") else "video"
    for kind, exts in (("image", IMAGE_EXT), ("video", VIDEO_EXT), ("audio", AUDIO_EXT), ("text", TEXT_EXT)):
        if ext in exts:
            return kind
    m = (mimetype or "").split("/")[0]
    if m in ("image", "video", "audio"):
        return m
    if mimetype in ("message/rfc822", "text/plain", "text/html", "application/pdf", "application/vnd.ms-outlook"):
        return "text"
    return None


def _ffmpeg(args, timeout=600):
    try:
        r = subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", *args],
                           capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise ConvertError("The file took too long to convert (over 10 minutes).")
    if r.returncode != 0:
        raise ConvertError("This file could not be converted. It may be damaged or use an unusual format.")


def _has_stream(path, kind):
    try:
        r = subprocess.run([FFPROBE, "-v", "error", "-select_streams", "a" if kind == "audio" else "v",
                            "-show_entries", "stream=index", "-of", "csv=p=0", path],
                           capture_output=True, text=True, timeout=60)
        return bool(r.stdout.strip())
    except Exception:
        return True  # let ffmpeg decide


def _duration(path):
    try:
        r = subprocess.run([FFPROBE, "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                           capture_output=True, text=True, timeout=60)
        return float(r.stdout.strip())
    except Exception:
        return 0.0


def to_image(src, dst, kind):
    if kind == "video":
        mid = _duration(src) / 2
        _ffmpeg(["-ss", f"{mid:.2f}", "-i", src, "-frames:v", "1", "-q:v", "2", dst])
        return
    try:
        with Image.open(src) as im:
            im.seek(0)
            im = ImageOps.exif_transpose(im)
            if im.mode in ("RGBA", "LA", "P"):
                im = im.convert("RGBA")
                bg = Image.new("RGB", im.size, (255, 255, 255))
                bg.paste(im, mask=im.split()[-1])
                im = bg
            im.convert("RGB").save(dst, "JPEG", quality=95)
    except Exception:
        _ffmpeg(["-i", src, "-frames:v", "1", "-q:v", "2", dst])  # HEIC, AVIF and other formats Pillow can't read


def to_video(src, dst):
    if not _has_stream(src, "video"):
        raise ConvertError("This file has no video picture to convert.")
    _ffmpeg(["-i", src, "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
             "-pix_fmt", "yuv420p", "-vf", "scale=trunc(iw/2)*2:trunc(ih/2)*2",
             "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", dst], timeout=900)


def to_audio(src, dst):
    if not _has_stream(src, "audio"):
        raise ConvertError("This file has no sound to convert.")
    # 16 kHz mono WAV: exactly what the voice detector reads (max 30 minutes)
    _ffmpeg(["-i", src, "-vn", "-ac", "1", "-ar", "16000", "-t", "1800", "-c:a", "pcm_s16le", dst])


def _html_to_text(s):
    s = re.sub(r"(?is)<(script|style|head)[^>]*>.*?</\1>", " ", s)
    s = re.sub(r"(?i)<a\s[^>]*href=[\"']([^\"']+)[\"'][^>]*>(.*?)</a>", r"\2 (\1)", s)  # keep link targets: phishing evidence
    s = re.sub(r"(?i)<br\s*/?>|</p>|</div>|</tr>|</li>|</h\d>", "\n", s)
    s = re.sub(r"<[^>]+>", " ", s)
    s = html_lib.unescape(s)
    s = re.sub(r"[ \t\r\f\v]+", " ", s)
    return re.sub(r"\n\s*\n+", "\n\n", s).strip()


def _decode(b):
    for enc in ("utf-8", "utf-16", "cp1252", "latin-1"):
        try:
            return b.decode(enc)
        except Exception:
            continue
    return b.decode("utf-8", "replace")


def _msg_to_text(src):
    """Outlook .msg (an OLE file): sender, subject, body, link targets and attachment names."""
    import olefile
    try:
        ole = olefile.OleFileIO(src)
    except Exception:
        raise ConvertError("This Outlook file could not be read.")
    try:
        def prop(code, base=""):
            for kind, enc in (("001F", "utf-16-le"), ("001E", "cp1252")):
                name = f"{base}__substg1.0_{code}{kind}"
                if ole.exists(name):
                    return ole.openstream(name).read().decode(enc, "replace").rstrip("\x00").strip()
            return ""

        def raw_prop(code):
            name = f"__substg1.0_{code}0102"
            return ole.openstream(name).read() if ole.exists(name) else b""

        sender_name = prop("0C1A")
        sender = prop("5D01") or prop("0C1F") or prop("0065")
        headers = prop("007D")  # original internet headers, when Outlook kept them
        reply_to = ""
        m = re.search(r"(?im)^Reply-To:\s*(.+)$", headers)
        if m:
            reply_to = m.group(1).strip()
        lines = [
            f"From: {sender_name} <{sender}>" if sender else (f"From: {sender_name}" if sender_name else ""),
            f"Reply-To: {reply_to}" if reply_to else "",
            f"To: {prop('0E04')}" if prop("0E04") else "",
            f"Subject: {prop('0037')}" if prop("0037") else "",
        ]
        body = prop("1000")
        html_raw = raw_prop("1013")
        if html_raw:
            html_text = _html_to_text(_decode(html_raw))
            # the HTML version keeps the real link targets (phishing evidence)
            if not body or len(re.findall(r"https?://", html_text)) > len(re.findall(r"https?://", body)):
                body = html_text
        names = []
        for entry in ole.listdir(streams=False, storages=True):
            if entry and entry[0].startswith("__attach_version1.0_") and len(entry) == 1:
                base = entry[0] + "/"
                n = prop("3707", base) or prop("3704", base)
                if n:
                    names.append(n)
        att = ("\n\nAttachments: " + ", ".join(names)) if names else ""
        return ("\n".join(l for l in lines if l) + "\n\n" + body.strip() + att).strip()
    finally:
        ole.close()


def _pdf_to_text(src):
    """PDF: the page text plus every link target (phishing PDFs hide their links in annotations)."""
    from pypdf import PdfReader
    try:
        reader = PdfReader(src)
        if reader.is_encrypted:
            try:
                reader.decrypt("")
            except Exception:
                raise ConvertError("This PDF is password-protected.")
        pages, links = [], []
        for page in reader.pages[:50]:
            pages.append((page.extract_text() or "").strip())
            for a in page.get("/Annots") or []:
                try:
                    uri = a.get_object().get("/A", {}).get("/URI")
                    if uri and str(uri) not in links:
                        links.append(str(uri))
                except Exception:
                    continue
    except ConvertError:
        raise
    except Exception:
        raise ConvertError("This PDF could not be read.")
    text = "\n\n".join(p for p in pages if p)
    if links:
        text += "\n\nLinks in this PDF:\n" + "\n".join(links)
    if not text.strip():
        raise ConvertError("No text was found in this PDF (it may be a scanned picture).")
    return text.strip()


def picture_to_text(src, folder):
    """The words in a screenshot or photo."""
    jpg = os.path.join(folder, "picture.jpg")
    to_image(src, jpg, "image")  # also opens HEIC, AVIF and other phone formats
    try:
        text = image_text.read(jpg, folder)
    except image_text.TooLong:
        raise ConvertError("This screenshot is too long to read in one go. Please split it into smaller pictures.")
    except (image_text.NoReader, subprocess.TimeoutExpired, ValueError) as e:
        print(f"⚠️ reading text from a picture failed: {e}")
        raise ConvertError("The text in this picture could not be read. Try a clearer or smaller screenshot.")
    if not text:
        raise ConvertError("No readable text was found in this picture.")
    return text


def eml_to_text(raw):
    msg = message_from_bytes(raw, policy=policy.default)
    head = "\n".join(f"{h}: {msg[h]}" for h in ("From", "Reply-To", "To", "Subject", "Date") if msg[h])
    body = msg.get_body(preferencelist=("plain", "html"))
    text = ""
    if body is not None:
        content = body.get_content()
        text = _html_to_text(content) if body.get_content_type() == "text/html" else content
    names = [p.get_filename() for p in msg.iter_attachments() if p.get_filename()]
    att = ("\n\nAttachments: " + ", ".join(names)) if names else ""
    return f"{head}\n\n{text.strip()}{att}".strip()


def sender_headers(src, ext):
    """The hidden lines that say who really sent an email (see sender_check.py); "" when the file has none."""
    try:
        if ext == ".eml":
            return sender_check.compact(open(src, "rb").read())
        if ext == ".msg":
            import olefile
            with olefile.OleFileIO(src) as ole:
                for kind, enc in (("001F", "utf-16-le"), ("001E", "cp1252")):
                    name = f"__substg1.0_007D{kind}"
                    if ole.exists(name):
                        return sender_check.compact(ole.openstream(name).read().decode(enc, "replace").strip("\x00\r\n "))
    except Exception as e:
        print(f"⚠️ sender headers not read: {e}")
    return ""


def to_text(src, ext):
    if ext == ".msg":
        return _msg_to_text(src)
    if ext == ".pdf":
        return _pdf_to_text(src)
    raw = open(src, "rb").read()
    if ext == ".eml":
        return eml_to_text(raw)
    if ext in (".html", ".htm"):
        return _html_to_text(_decode(raw))
    if ext == ".docx":
        try:
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                xml = z.read("word/document.xml").decode("utf-8", "replace")
        except Exception:
            raise ConvertError("This Word file could not be read.")
        xml = re.sub(r"</w:p>", "\n", xml)
        xml = re.sub(r"<w:tab/>", "\t", xml)
        return html_lib.unescape(re.sub(r"<[^>]+>", "", xml)).strip()
    return _decode(raw).strip()


@bp.route("/convert", methods=["POST"])
def convert():
    f = request.files.get("file")
    target = (request.form.get("target") or "").lower()
    if not f or not f.filename:
        return jsonify({"error": "No file was uploaded."}), 400
    if target not in OUT:
        return jsonify({"error": "Choose what to convert to: image, video, audio or text."}), 400
    ext = os.path.splitext(f.filename)[1].lower()
    kind = kind_of(f.filename, f.mimetype)
    if kind is None:
        return jsonify({"error": "This file type is not supported by the converter."}), 400
    if kind not in ALLOWED[target] or (target == "video" and kind == "image" and ext != ".gif"):
        an = lambda w: "an" if w[0] in "aeiou" else "a"
        return jsonify({"error": f"{an(kind).capitalize()} {kind} file can't be turned into {an(target)} {target} file."}), 400

    tmp = tempfile.mkdtemp(prefix="sentinel-convert-")
    try:
        src = os.path.join(tmp, "input" + (ext if re.fullmatch(r"\.[a-z0-9]{1,6}", ext) else ""))
        f.save(src)
        out_ext, mime = OUT[target]
        dst = os.path.join(tmp, "output" + out_ext)
        if target == "image":
            to_image(src, dst, kind)
        elif target == "video":
            to_video(src, dst)
        elif target == "audio":
            to_audio(src, dst)
        else:
            text = picture_to_text(src, tmp) if kind == "image" else to_text(src, ext)
            if not text:
                raise ConvertError("No readable text was found in this file.")
            open(dst, "w", encoding="utf-8").write(text)
        if not os.path.exists(dst) or os.path.getsize(dst) == 0:
            raise ConvertError("The conversion produced an empty file.")
        data = io.BytesIO(open(dst, "rb").read())
        stem = re.sub(r"[^\w\- ]+", "_", os.path.splitext(f.filename)[0])[:80] or "converted"
        resp = send_file(data, mimetype=mime, as_attachment=True, download_name=f"{stem}{out_ext}")
        hidden = sender_headers(src, ext) if target == "text" else ""
        if hidden:
            resp.headers["X-Sender-Headers"] = base64.b64encode(hidden.encode("utf-8", "replace")[:9000]).decode()
        return resp
    except ConvertError as e:
        return jsonify({"error": str(e)}), 422
    except Exception as e:
        print(f"⚠️ convert failed: {e}")
        return jsonify({"error": "The conversion failed. Please try another file."}), 500
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


# ---------------------------------------------------------------------------
# Links: fetch a public video from a social / video site, then convert it.
# POST /convert/url  (JSON: url, target = video | audio)
# Safety: only well-known video sites (no arbitrary web addresses, so the server can't be pointed
# at internal machines), one video only (no playlists), public posts only (no logins / cookies),
# max 15 minutes, max 200 MB, 720p at most. The download is deleted straight after converting.
# ---------------------------------------------------------------------------
from urllib.parse import urlparse

URL_SITES = {
    # host (and its sub-domains)  -> yt-dlp extractor name prefix
    "youtube.com": "youtube", "youtu.be": "youtube",
    "instagram.com": "instagram",
    "tiktok.com": "tiktok",
    "facebook.com": "facebook", "fb.watch": "facebook",
    "x.com": "twitter", "twitter.com": "twitter",
    "vimeo.com": "vimeo",
    "dailymotion.com": "dailymotion", "dai.ly": "dailymotion",
    "reddit.com": "reddit", "redd.it": "reddit",
    "linkedin.com": "linkedin",
    "twitch.tv": "twitch",
    "soundcloud.com": "soundcloud",
    "streamable.com": "streamable",
    "threads.net": "threads", "threads.com": "threads",
}
URL_MAX_SECONDS = 15 * 60
URL_MAX_BYTES = 200 * 1024 * 1024


def _site_for(url):
    try:
        p = urlparse(url.strip())
    except Exception:
        return None
    if p.scheme not in ("http", "https") or not p.hostname:
        return None
    host = p.hostname.lower().rstrip(".")
    for domain, site in URL_SITES.items():
        if host == domain or host.endswith("." + domain):
            return site
    return None


def _fetch_link(url, site, folder, target):
    import yt_dlp
    from yt_dlp.utils import DownloadError, match_filter_func

    fmt = ("bestaudio/best" if target == "audio" else
           "bv*[height<=720][vcodec^=avc1]+ba[acodec^=mp4a]/b[height<=720][vcodec^=avc1]/bv*[height<=720]+ba/b[height<=720]/b")
    opts = {
        "format": fmt,
        "merge_output_format": "mp4",
        "outtmpl": os.path.join(folder, "download.%(ext)s"),
        "noplaylist": True,
        "playlist_items": "1",
        "max_filesize": URL_MAX_BYTES,
        "match_filter": match_filter_func(f"!is_live & duration <=? {URL_MAX_SECONDS}"),
        "allowed_extractors": [site],  # only this site's extractor: never the generic web one
        "ffmpeg_location": os.path.dirname(FFMPEG) if os.path.dirname(FFMPEG) else None,
        "js_runtimes": {"node": {}},  # YouTube needs a JavaScript runtime; Node.js is already installed
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "cachedir": False,
        "socket_timeout": 30,
        "retries": 2,
    }
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url, download=True)
    except DownloadError as e:
        msg = str(e).lower()
        if "login" in msg or "sign in" in msg or "private" in msg or "cookies" in msg or "age" in msg:
            raise ConvertError("This post is private or needs a login, so it can't be fetched. "
                               "Save the video from the app and upload the file instead.")
        if "unsupported url" in msg or "no suitable extractor" in msg:
            raise ConvertError("This link isn't a video page we can read. Open the video itself and copy its link.")
        if "does not pass filter" in msg or "skipping" in msg:
            raise ConvertError(f"Only videos up to {URL_MAX_SECONDS // 60} minutes can be fetched (live streams can't).")
        if "impersonat" in msg or "403" in msg or "forbidden" in msg or "blocked" in msg:
            raise ConvertError("This site refused the automatic download. Try again in a minute, or save the video "
                               "from the site or app and upload the file instead.")
        if "unavailable" in msg or "removed" in msg or "not available" in msg:
            raise ConvertError("This video is unavailable (removed, region-locked or private).")
        raise ConvertError("The video could not be fetched from this link. Check the link, or upload the file instead.")
    if info is None:
        raise ConvertError(f"Only videos up to {URL_MAX_SECONDS // 60} minutes can be fetched (live streams can't).")
    if info.get("_type") == "playlist":
        raise ConvertError("This is a playlist or profile link. Open one video and copy its link.")
    files = [os.path.join(folder, n) for n in os.listdir(folder) if n.startswith("download.") and not n.endswith(".part")]
    if not files:
        raise ConvertError("The video was too large to fetch (over 200 MB) or had no downloadable file.")
    return max(files, key=os.path.getsize), (info.get("title") or "video")


def _is_web_mp4(path):
    """Already H.264 + AAC in MP4? Then it only needs a quick copy, not a slow re-encode."""
    try:
        r = subprocess.run([FFPROBE, "-v", "error", "-show_entries", "stream=codec_type,codec_name",
                            "-of", "csv=p=0", path], capture_output=True, text=True, timeout=60)
        codecs = {tuple(l.split(",")[::-1]) for l in r.stdout.split() if "," in l}
        v = {c for t, c in codecs if t == "video"}
        a = {c for t, c in codecs if t == "audio"}
        return path.lower().endswith(".mp4") and v == {"h264"} and a <= {"aac"}
    except Exception:
        return False


@bp.route("/convert/url", methods=["POST"])
def convert_url():
    body = request.get_json(silent=True) or {}
    url = str(body.get("url") or "").strip()
    target = str(body.get("target") or "").lower()
    if target not in ("video", "audio"):
        return jsonify({"error": "A link can be turned into a video or an audio file."}), 400
    if not url:
        return jsonify({"error": "Paste a link to a video."}), 400
    site = _site_for(url)
    if not site:
        return jsonify({"error": "Links from YouTube, Instagram, TikTok, Facebook, X (Twitter), Vimeo, Dailymotion, "
                                 "Reddit, LinkedIn, Twitch, SoundCloud, Streamable and Threads are supported."}), 400

    tmp = tempfile.mkdtemp(prefix="sentinel-url-")
    try:
        src, title = _fetch_link(url, site, tmp, target)
        out_ext, mime = OUT[target]
        dst = os.path.join(tmp, "output" + out_ext)
        if target == "audio":
            to_audio(src, dst)
        elif _is_web_mp4(src):
            _ffmpeg(["-i", src, "-c", "copy", "-movflags", "+faststart", dst])
        else:
            to_video(src, dst)
        if not os.path.exists(dst) or os.path.getsize(dst) == 0:
            raise ConvertError("The conversion produced an empty file.")
        data = io.BytesIO(open(dst, "rb").read())
        stem = re.sub(r"[^\w\- ]+", "_", title)[:80].strip(" _") or "video"
        resp = send_file(data, mimetype=mime, as_attachment=True, download_name=f"{stem}{out_ext}")
        resp.headers["X-Source-Title"] = re.sub(r"[^\x20-\x7e]", "", title)[:150]
        resp.headers["Access-Control-Expose-Headers"] = "X-Source-Title, Content-Disposition"
        return resp
    except ConvertError as e:
        return jsonify({"error": str(e)}), 422
    except Exception as e:
        print(f"⚠️ convert from link failed: {e}")
        return jsonify({"error": "The video could not be fetched from this link."}), 500
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
