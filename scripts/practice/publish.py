"""Install, update, or withdraw one static practice page without changing the event app."""
from pathlib import Path
import ctypes, fcntl, hashlib, json, os, re, sys, tempfile, urllib.request

assert not sys.flags.optimize
os.umask(0o077)
here = Path.cwd()
release = Path("/opt/ssbs-web-releases/20261128T162355Z")
dest = release / "export"
slug = (here / "practice-path").read_text().split("/")[0]
assert re.fullmatch(r"hunt-[a-f0-9]{24}", slug)
pages = {slug + "/play.html", slug + "/offline.js"}
maps = {"assets/" + slug + "-" + kind + "-" + floor + ".webp"
        for kind in ["plan", "view"] for floor in ["B1", "1F", "2F", "3F", "4F", "5F"]}

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def fetch(name):
    url = "https://ssbs.app/" + name.removesuffix(".br")
    req = urllib.request.Request(url, headers={"Accept-Encoding": "br" if name.endswith(".br") else "identity"})
    with urllib.request.urlopen(req, timeout=12) as r:
        assert r.status == 200 and r.url == url
        return r.read()

def check_files(base, files):
    for name, digest in files.items():
        assert not (base / name).is_symlink() and sha(base / name) == digest, name

def manifest(folder):
    assert (folder / "practice-path").read_text() == slug + "/play.html"
    files = {}
    for line in (folder / "practice.sha256").read_text().splitlines():
        digest, name = line.split("  ", 1)
        assert name not in files and re.fullmatch("[0-9a-f]{64}", digest)
        files[name] = digest
    src = folder / "web"
    html = (src / slug / "play.html").read_text()
    assert "noindex,nofollow,noarchive" in html
    bundle, = re.findall(r'src="/(assets/hunt-[a-f0-9]{24})\.js"', html)
    unique = {bundle + ext for ext in [".css", ".css.br", ".js", ".js.br", "-1.webp", "-2.webp", "-3.webp"]}
    assert set(files) == pages | maps | unique
    expected = {"/" + n for n in files if not n.endswith((".br", "/offline.js"))} | {"/mark.svg", "/fonts/gloock.woff2"}
    worker = (src / slug / "offline.js").read_text()
    assert set(json.loads(worker.splitlines()[0].removeprefix("const urls=").removesuffix(";"))) == expected
    check_files(src, files)
    script = (src / (bundle + ".js")).read_text()
    assert not any(token in script for token in ["/private-show", "/live/v1", "/api/v1/", "/draw", "/control",
                                                "/poll", "/lab/", "/admin", "nyp_language", "x_field_1"])
    assert not any(p.name.endswith(".map") for p in src.rglob("*"))
    return files

def exchange(a, b):
    # Linux RENAME_EXCHANGE moves both page files in one step, retaining a rollback copy.
    rename = ctypes.CDLL(None, use_errno=True).renameat2
    if rename(-100, os.fsencode(a), -100, os.fsencode(b), 2) != 0:
        raise OSError(ctypes.get_errno(), "Could not exchange practice directories")

files = manifest(here)
lock = open(release / ".phone-release.lock", "a")
fcntl.flock(lock, fcntl.LOCK_EX)
live = os.readlink(dest / ".active")
argv = sys.argv[1:]
if argv == ["withdraw"]:
    assert {p.name for p in (dest / slug).iterdir()} == {"play.html", "offline.js"}
    check_files(dest, files)
    os.rename(dest / slug, here / "withdrawn")
    for name in files.keys() - pages:
        (dest / name).unlink()
    print("Withdrew practice route only")
    sys.exit()

old = {}
if len(argv) == 2 and argv[0] == "replace":
    previous = Path(argv[1]).resolve()
    assert previous.parent == here.parent and previous != here
    old = manifest(previous)
    check_files(dest, old)
    assert old.keys() & files.keys() == maps | pages
    assert all(files[name] == old[name] for name in maps)
    assert not (dest / slug).is_symlink()
    assert {p.name for p in (dest / slug).iterdir()} == {"play.html", "offline.js"}
else:
    assert argv == ["publish"] and not os.path.lexists(dest / slug)

assert live == ".versions/activities-20261227T175917Z"
state = json.loads(fetch("live/v1/state"))
assert state["eventActive"] is False and state["audienceLocked"] is False
assets = files.keys() - old.keys() - pages
assert all(not os.path.lexists(dest / p) for p in assets)
for path in ["mark.svg", "fonts/gloock.woff2"]:
    assert sha(dest / path) == sha(here / "web" / path)
before = {name: sha(dest / name) for name in ["sw.js", "index.html"]}
placed, removed = [], []
switched = False
with tempfile.TemporaryDirectory(dir=here) as temporary:
    folder = Path(temporary) / slug
    folder.mkdir()
    for name in pages:
        os.link(here / "web" / name, folder / Path(name).name)
    folder.chmod(0o755)
    try:
        for name in assets:
            os.link(here / "web" / name, dest / name)
            placed.append(name)
        if old:
            exchange(folder, dest / slug)
        else:
            os.rename(folder, dest / slug)
        switched = True
        check_files(dest, files)
        for name in sorted(files):
            assert hashlib.sha256(fetch(name)).hexdigest() == files[name], name
        assert all(slug.encode() not in fetch(path) for path in ["", "live", "lottery", "prizes", "sw.js"])
        assert os.readlink(dest / ".active") == live and all(sha(dest / n) == h for n, h in before.items())
        for name in old.keys() - files.keys():
            assert sha(dest / name) == old[name]
            (dest / name).unlink()
            removed.append(name)
    except BaseException:
        for name in removed:
            os.link(previous / "web" / name, dest / name)
        if switched:
            if old:
                exchange(folder, dest / slug)
            else:
                os.rename(dest / slug, folder)
        for name in placed:
            (dest / name).unlink()
        raise
print("Verified all 21 public practice files and unchanged app shell")
