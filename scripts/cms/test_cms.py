import difflib
import shutil
from pathlib import Path

import pytest

import cms
from yamledit import Document, EditError, load

REPO = Path(__file__).resolve().parents[2]


@pytest.fixture
def client(tmp_path):
    """The app on a copy of src/ (datasets, scripts, vendor and node_modules linked) so edits stay local."""
    src = tmp_path / "src"
    shutil.copytree(REPO / "src", src, ignore=lambda folder, names: ["datasets"] if Path(folder) == REPO / "src" else [])
    (src / "datasets").symlink_to(REPO / "src" / "datasets")
    for name in ("scripts", "vendor", "node_modules"):
        (tmp_path / name).symlink_to(REPO / name)
    shutil.copyfile(REPO / "package.json", tmp_path / "package.json")
    cms.app.config.update(SRC=src, TESTING=True)
    yield cms.app.test_client()
    cms.app.config["SRC"] = REPO / "src"


def view(client, slug):
    return (cms.src() / "views" / slug / "view.yml").read_text(encoding="utf8")


def post(client, url, **body):
    return client.post(url, json=body, headers={"Origin": "http://127.0.0.1:8766"})


def changed_lines(before, after):
    return [line for line in difflib.ndiff(before.splitlines(), after.splitlines()) if line[:1] in "+-"]


def test_pages_render(client):
    for url in ["/", "/views/rounding", "/views/cohens-kappa", "/views/world-map", "/datasets"]:
        assert client.get(url).status_code == 200, url
    overview = client.get("/").get_data(as_text=True)
    assert all(f'href="/views/{slug}"' in overview for slug in cms.folders("view"))
    assert len(cms.folders("view")) > 10


def test_set_changes_only_the_field(client):
    before = view(client, "rounding")
    old = load(before)["description"]
    response = post(client, "/api/set", file="view", slug="rounding", path=["description"], value="Round it.", old=old)
    assert response.json == {"ok": True, "check": {"ok": True, "error": None}}
    after = view(client, "rounding")
    assert load(after)["description"] == "Round it."
    assert sorted(changed_lines(before, after)) == sorted([f"- description: {before.split('description: ')[1].splitlines()[0]}",
                                                           "+ description: Round it."])


def test_required_field_and_stale_value_are_rejected(client):
    before = view(client, "rounding")
    title = load(before)["title"]
    assert post(client, "/api/set", file="view", slug="rounding", path=["title"], value="", old=title).status_code == 400
    assert post(client, "/api/set", file="view", slug="rounding", path=["title"], value="X", old="stale").status_code == 409
    assert view(client, "rounding") == before


def test_optional_field_is_removed_when_cleared(client):
    old = load(view(client, "rounding"))["source"]
    assert post(client, "/api/set", file="view", slug="rounding", path=["source"], value=None, old=old).json["ok"]
    assert "source" not in load(view(client, "rounding"))


def test_edit_exercise_tags(client):
    response = post(client, "/api/set", file="view", slug="rounding", path=["exercises", 0, "tags"],
                    value=["decimals"], old=None)
    assert response.json["check"]["ok"]
    assert load(view(client, "rounding"))["exercises"][0]["tags"] == ["decimals"]


def test_dataset_credit(client, tmp_path):
    # Datasets are linked from the real repo, so point at a copied dataset folder for this edit.
    (cms.src() / "datasets").unlink()
    shutil.copytree(REPO / "src" / "datasets" / "world-countries", cms.src() / "datasets" / "world-countries",
                    ignore=shutil.ignore_patterns("files"))
    response = post(client, "/api/set", file="dataset", slug="world-countries", path=["license"],
                    value="CC0", old="Public domain")
    assert response.status_code == 200
    assert load((cms.src() / "datasets/world-countries/dataset.yml").read_text())["license"] == "CC0"


def test_requests_are_checked(client):
    assert post(client, "/api/set", file="view", slug="../x", path=["title"], value="x").status_code == 400
    assert post(client, "/api/set", file="view", slug="rounding", path=[], value="x").status_code == 400
    assert client.post("/api/set", data="file=view", content_type="application/x-www-form-urlencoded").status_code == 415
    assert client.post("/api/set", json={}, headers={"Origin": "http://evil.example"}).status_code == 403
    assert client.get("/", headers={"Host": "evil.example"}).status_code == 403


def test_every_manifest_round_trips():
    for path in [*REPO.glob("src/views/*/view.yml")]:
        text = path.read_text(encoding="utf8")
        doc = Document(text)
        for key, value in list(doc.data.items()):
            if not isinstance(value, (dict, list)):
                doc.set([key], value)
        assert doc.text == text, path


def test_inline_collections_reject_structural_edits():
    doc = Document("a: {b: 1, c: 2}\n")
    with pytest.raises(EditError):
        doc.delete(["a", "b"])
    doc.set(["a", "b"], "x, y")
    assert doc.text == "a: {b: 'x, y', c: 2}\n"
