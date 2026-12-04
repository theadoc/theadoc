"""theadoc content admin: an overview of every view, with inline edits written straight back to src/*.yml."""
import argparse
import json
import os
import re
import subprocess
import tempfile
from pathlib import Path

from flask import Flask, abort, jsonify, render_template, request, send_file

from yamledit import Document, EditError, get

REPO = Path(__file__).resolve().parents[2]
SLUG = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
FILES = {"view": "views/{}/view.yml", "dataset": "datasets/{}/dataset.yml"}
REQUIRED = {"title", "description", "id", "kind"}
NUMBERS = {"order"}
BOOLEANS = {"media"}

app = Flask(__name__)
app.json.sort_keys = False  # items rendered into data-item keep their YAML key order
app.config.update(SRC=REPO / "src", SITE="http://127.0.0.1:8000", ALLOWED_HOSTS={"127.0.0.1", "localhost"})


# --- files ------------------------------------------------------------------------------------------

def src():
    return app.config["SRC"]


def yml_path(kind, slug):
    if kind not in FILES or not isinstance(slug, str) or not SLUG.fullmatch(slug):
        abort(400, "Unknown file")
    path = src() / FILES[kind].format(slug)
    if path.is_symlink() or not path.is_file():
        abort(404, "No such file")
    return path


def folders(kind):
    return sorted(p.parent.name for p in src().glob(FILES[kind].format("*")) if SLUG.fullmatch(p.parent.name))


def read_doc(kind, slug):
    return Document(yml_path(kind, slug).read_text(encoding="utf8"))


def write(path, text):
    handle, temp = tempfile.mkstemp(dir=path.parent, prefix=".cms-", suffix=".yml")
    with os.fdopen(handle, "w", encoding="utf8") as stream:
        stream.write(text)
    os.chmod(temp, path.stat().st_mode & 0o777)
    os.replace(temp, path)


def catalog():
    """The resolved catalog from src/catalog.mjs, the same loader the build uses."""
    script = Path(__file__).with_name("catalog_dump.mjs")
    env = {**os.environ, "CMS_SRC": str(src())}
    try:
        result = subprocess.run(["node", str(script)], cwd=src().parent, env=env, capture_output=True, text=True,
                                timeout=60)
        return json.loads(result.stdout)
    except (OSError, ValueError, subprocess.TimeoutExpired) as error:
        return {"ok": False, "error": f"Could not run the catalog check: {error}"}


def check():
    result = catalog()
    return {"ok": result["ok"], "error": result.get("error")}


@app.before_request
def local_only():
    host = (request.host or "").rsplit(":", 1)[0]
    if host not in app.config["ALLOWED_HOSTS"]:
        abort(403)
    if request.method == "POST":
        origin = request.headers.get("Origin")
        if origin and re.sub(r"^https?://", "", origin).rsplit(":", 1)[0] not in app.config["ALLOWED_HOSTS"]:
            abort(403)
        if not request.is_json:
            abort(415)


@app.errorhandler(400)
@app.errorhandler(404)
@app.errorhandler(409)
def json_error(error):
    if request.path.startswith("/api/"):
        return jsonify(ok=False, error=error.description), error.code
    return error


# --- pages ------------------------------------------------------------------------------------------

@app.context_processor
def globals_():
    return {"site": app.config["SITE"]}


@app.get("/")
def overview():
    result = catalog()
    resolved = {e["slug"]: e for e in result.get("entries", [])}
    views = []
    for slug in folders("view"):
        data = read_doc("view", slug).data
        views.append({"slug": slug, "data": data,
                      "preview": (src() / "views" / slug / "preview.png").is_file()})
    order = {slug: index for index, slug in enumerate(resolved)}
    views.sort(key=lambda v: order.get(v["slug"], len(order)))
    return render_template("index.html", views=views, catalog=result)


@app.get("/views/<slug>")
def view_page(slug):
    doc = read_doc("view", slug)
    return render_template("view.html", slug=slug, data=doc.data, catalog=catalog())


@app.get("/datasets")
def datasets_page():
    items = [{"slug": slug, "data": read_doc("dataset", slug).data} for slug in folders("dataset")]
    return render_template("datasets.html", datasets=items, catalog=check())


def signal_graph():
    """The baked signal graph and its problems, from scripts/signals-graph.mjs."""
    script = REPO / "scripts" / "signals-graph.mjs"
    try:
        result = subprocess.run(["node", str(script), "--json"], cwd=REPO, capture_output=True, text=True, timeout=120)
        return json.loads(result.stdout)
    except (OSError, ValueError, subprocess.TimeoutExpired) as error:
        return {"graph": {"namespaces": [], "views": [], "topics": [], "cooccurrence": []},
                "problems": [f"Could not bake the signal graph: {error}"]}


@app.get("/signals")
def signals_page():
    result = signal_graph()
    graph = result["graph"]
    # A two-column drawing: views on the left, namespaces on the right.
    views = [v for v in graph["views"] if v["emits"] or v["reads"]]
    rows = max(len(views), len(graph["namespaces"]), 1)
    return render_template("signals.html", graph=graph, problems=result["problems"], views=views, rows=rows,
                           catalog=check())


@app.get("/preview/<slug>.png")
def preview(slug):
    if not SLUG.fullmatch(slug):
        abort(404)
    path = src() / "views" / slug / "preview.png"
    if not path.is_file() or path.is_symlink():
        abort(404)
    return send_file(path, max_age=0)


# --- api --------------------------------------------------------------------------------------------

def coerce(path, value):
    field = path[-1] if path else None
    if value == "" or value == []:
        value = None
    if value is None:
        if field in REQUIRED:
            abort(400, f"{field} cannot be empty")
        return None
    if field in NUMBERS:
        if isinstance(value, bool) or not isinstance(value, (int, float)):
            abort(400, f"{field} must be a number")
        return int(value) if float(value).is_integer() else value
    if field in BOOLEANS and not isinstance(value, bool):
        abort(400, f"{field} must be true or false")
    if isinstance(value, str):
        value = value.strip()
        if not value and field in REQUIRED:
            abort(400, f"{field} cannot be empty")
    return value


def body():
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        abort(400, "Expected a JSON object")
    path = payload.get("path")
    if not isinstance(path, list) or not path or not all(isinstance(s, (str, int)) and not isinstance(s, bool)
                                                         for s in path):
        abort(400, "Invalid path")
    return payload, path


def apply(kind, slug, edit):
    file = yml_path(kind, slug)
    doc = Document(file.read_text(encoding="utf8"))
    try:
        edit(doc)
    except EditError as error:
        abort(400, str(error))
    write(file, doc.text)
    return jsonify(ok=True, check=check())


def expect(doc, path, old):
    if get(doc.data, path) != old:
        abort(409, "The file changed since this page loaded. Reload to see the current version.")


@app.post("/api/set")
def api_set():
    payload, path = body()
    value = coerce(path, payload.get("value"))

    def edit(doc):
        expect(doc, path, payload.get("old"))
        doc.set(path, value)
    return apply(payload.get("file"), payload.get("slug"), edit)


@app.post("/api/append")
def api_append():
    payload, path = body()
    item = payload.get("item")
    if item is None:
        abort(400, "Missing item")

    def edit(doc):
        doc.append(path, item)
    return apply(payload.get("file"), payload.get("slug"), edit)


@app.post("/api/delete")
def api_delete():
    payload, path = body()

    def edit(doc):
        expect(doc, path, payload.get("old"))
        doc.delete(path)
    return apply(payload.get("file"), payload.get("slug"), edit)


@app.post("/api/check")
def api_check():
    result = subprocess.run(["npm", "run", "--silent", "check:views"], cwd=REPO, capture_output=True, text=True,
                            timeout=600)
    return jsonify(ok=result.returncode == 0, output=(result.stdout + result.stderr).strip() or "No output.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8766)
    parser.add_argument("--site", default=os.environ.get("VIZINT_SITE", "http://127.0.0.1:8000"),
                        help="where the built site is served, for view links")
    parser.add_argument("--debug", action="store_true")
    args = parser.parse_args()
    app.config["SITE"] = args.site.rstrip("/")
    print(f"theadoc CMS  http://127.0.0.1:{args.port}")
    app.run(host="127.0.0.1", port=args.port, debug=args.debug)


if __name__ == "__main__":
    main()
