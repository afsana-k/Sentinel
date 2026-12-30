"""Class demo: puts Sentinel online for classmates and shows a QR code. Started by start-class-demo.bat.

  python class_demo.py           asks first, then opens a public address (Cloudflare quick tunnel, free)
  python class_demo.py --local   the same, but only on this laptop (for testing: nothing goes online)
"""
import base64, ctypes, os, re, secrets, shutil, subprocess, sys, threading, time, urllib.request, webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "class-demo")
PORT = 5080
LOCAL = "--local" in sys.argv
CLOUDFLARED = shutil.which("cloudflared") or r"C:\Program Files (x86)\cloudflared\cloudflared.exe"
children = []


def up(url, timeout=3):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "sentinel-check"}), timeout=timeout) as r:
            return r.status == 200
    except Exception:
        return False


def wait_for(url, seconds, child=None):
    end = time.time() + seconds
    while time.time() < end:
        if up(url):
            return True
        if child and child.poll() is not None:
            return False
        time.sleep(1.5)
    return False


def start(name, cmd, cwd, env=None):
    log = open(os.path.join(OUT, f"{name}.log"), "w", encoding="utf-8", errors="replace")
    p = subprocess.Popen(cmd, cwd=cwd, env={**os.environ, "PYTHONIOENCODING": "utf-8", **(env or {})},
                         stdin=subprocess.DEVNULL, stdout=log, stderr=subprocess.STDOUT)
    children.append(p)
    return p


def stop_all():
    for p in reversed(children):
        if p.poll() is None:
            p.terminate()
    for p in children:
        try:
            p.wait(8)
        except Exception:
            p.kill()
    ctypes.windll.kernel32.SetThreadExecutionState(0x80000000)
    qr = os.path.join(OUT, "qr.html")
    if os.path.exists(qr):
        os.remove(qr)      # the address no longer works


def fail(text):
    print("\n  STOPPED: " + text)
    stop_all()
    sys.exit(1)


def qr_page(url):
    import cv2
    code = cv2.QRCodeEncoder_create().encode(url)
    code = cv2.copyMakeBorder(code, 4, 4, 4, 4, cv2.BORDER_CONSTANT, value=255)
    code = cv2.resize(code, None, fx=20, fy=20, interpolation=cv2.INTER_NEAREST)
    if cv2.QRCodeDetector().detectAndDecode(code)[0] != url:
        fail("the QR code could not be made correctly.")
    img = base64.b64encode(cv2.imencode(".png", code)[1].tobytes()).decode()
    page = f"""<!doctype html><html lang="en"><meta charset="utf-8"><title>Sentinel AI: class demo</title>
<style>*{{box-sizing:border-box}}body{{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;gap:5vw;flex-wrap:wrap;
padding:4vh 5vw;font-family:Inter,"Segoe UI",sans-serif;background:#0b1220;color:#f1f5f9}}img{{width:min(68vh,86vw);border-radius:20px;background:#fff;display:block}}
section{{max-width:560px}}h1{{font-size:clamp(34px,4.4vw,64px);margin:0 0 6px;letter-spacing:-.02em}}p,li{{font-size:clamp(18px,1.6vw,26px);line-height:1.5;color:#cbd5e1}}
ol{{padding-left:1.2em}}b{{color:#fff}}.u{{font-size:clamp(15px,1.25vw,20px);color:#5eead4;word-break:break-all}}.s{{font-size:clamp(14px,1.05vw,17px);color:#94a3b8}}</style>
<img src="data:image/png;base64,{img}" alt="QR code for {url}"><section><h1>Try Sentinel AI</h1><p>Can it spot the fake?</p>
<ol><li><b>Scan</b> the code with your phone camera</li><li><b>Create an account</b> (use a new password, not one you use elsewhere)</li>
<li><b>Check</b> a link, email, image, voice or short video</li></ol><p class="u">{url}</p>
<p class="s">Videos wait in a line: 2 per person. Only upload files you are allowed to share.</p></section></html>"""
    path = os.path.join(OUT, "qr.html")
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(page)
    return path


def main():
    os.makedirs(OUT, exist_ok=True)
    print("\n  SENTINEL AI - CLASS DEMO\n")
    if up(f"http://127.0.0.1:{PORT}/health"):
        sys.exit("  A class demo is already running. Close its window first.")
    if not LOCAL:
        if not os.path.exists(CLOUDFLARED):
            sys.exit("  cloudflared was not found, so there is no way to open a public address.")
        print("  This puts Sentinel on the internet from this laptop until you close this window.")
        print("  Anyone who has the QR code or the address can open it and make an account.\n")
        if input("  Type YES to go online: ").strip().upper() != "YES":
            sys.exit("  Nothing was started.")
    # keep the laptop awake while the demo runs
    ctypes.windll.kernel32.SetThreadExecutionState(0x80000000 | 0x00000001 | 0x00000002)

    print("\n  1/4  Preparing the website...")
    npx = shutil.which("npx.cmd") or shutil.which("npx")
    b = subprocess.run([npx, "vite", "build", "-c", "vite.class.config.js"], cwd=os.path.join(ROOT, "frontend"),
                       capture_output=True, text=True, encoding="utf-8", errors="replace")
    if b.returncode:
        fail("the website could not be built.\n" + (b.stderr or b.stdout)[-800:])

    if up("http://127.0.0.1:5001/"):
        print("  2/4  Detection models are already running.")
    else:
        print("  2/4  Loading the detection models (about a minute)...")
        m = start("models", [sys.executable, "app.py"], os.path.join(ROOT, "model-server"), {"SENTINEL_HOST": "127.0.0.1"})
        if not wait_for("http://127.0.0.1:5001/", 240, m):
            fail(r"the detection models did not start. See class-demo\models.log")

    print("  3/4  Starting the server...")
    # A new random sign-in key every time: old or guessed sign-ins don't work on the public address.
    s = start("server", [shutil.which("node"), "src/app.js"], os.path.join(ROOT, "backend"),
              {"CLASS_DEMO": "1", "PORT": str(PORT), "JWT_SECRET": secrets.token_hex(48)})
    if not wait_for(f"http://127.0.0.1:{PORT}/health", 40, s):
        fail(r"the server did not start (is MongoDB running?). See class-demo\server.log")

    if LOCAL:
        url = f"http://localhost:{PORT}"
        print("  4/4  Local test: not going online.")
    else:
        print("  4/4  Opening the public address...")
        t = start("tunnel", [CLOUDFLARED, "tunnel", "--no-autoupdate", "--url", f"http://127.0.0.1:{PORT}"], ROOT)
        url, end = None, time.time() + 60
        while not url and time.time() < end and t.poll() is None:
            time.sleep(1)
            text = open(os.path.join(OUT, "tunnel.log"), encoding="utf-8", errors="replace").read()
            hit = re.search(r"https://(?!api\.)[a-z0-9-]+\.trycloudflare\.com", text)
            url = hit and hit.group(0)
        if not url:
            fail(r"no public address was given (internet problem?). See class-demo\tunnel.log")
        time.sleep(8)      # new addresses need a few seconds before they can be found
        if not wait_for(url + "/health", 60):
            print("       The address is not answering yet. Test the QR code with your own phone first.")

    page = qr_page(url)
    if "--no-browser" not in sys.argv:
        webbrowser.open("file:///" + page.replace("\\", "/"))
    print(f"\n  READY: {url}\n  The QR code is open in your browser (press F11 for full screen).")
    print("  To stop and go offline: press Enter here, or close this window.\n")

    done = threading.Event()
    threading.Thread(target=lambda: (sys.stdin.readline(), done.set()), daemon=True).start()
    while not done.wait(3):
        for p in children:
            if p.poll() is not None:
                fail("a part of the demo stopped by itself. See the .log files in the class-demo folder, then start again.")
    stop_all()
    print("  Offline. Everything has been closed.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        stop_all()
