import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)
SHARED_TUTORIALS = json.loads(
    (Path(__file__).resolve().parents[2] / "shared" / "tutorials.json").read_text(
        encoding="utf-8"
    )
)


def test_health():
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "version": "0.1.0"}


@pytest.mark.parametrize("origin", ["http://localhost:5173", "http://127.0.0.1:5173"])
def test_cors_preflight(origin):
    response = client.options(
        "/api/guidance",
        headers={"Origin": origin, "Access-Control-Request-Method": "POST"},
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin


def test_tutorial_collection_matches_shared_contract():
    response = client.get("/api/tutorials")
    assert response.status_code == 200
    tutorials = response.json()["tutorials"]
    assert len(tutorials) == 8
    assert {tutorial["id"] for tutorial in tutorials} == {
        "yacht", "sloth", "bird", "tulip", "fox_head", "cat", "cup", "rabbit_head_v2",
    }
    assert response.json() == SHARED_TUTORIALS


@pytest.mark.parametrize("tutorial", SHARED_TUTORIALS["tutorials"], ids=lambda t: t["id"])
def test_tutorial_detail_matches_shared_contract(tutorial):
    response = client.get(f"/api/tutorials/{tutorial['id']}")
    assert response.status_code == 200
    assert response.json() == tutorial
    assert 3 <= len(tutorial["actions"]) <= 8
    assert len(tutorial["foldFrames"]) == len(tutorial["actions"]) + 1
    assert all(frame["faces"] for frame in tutorial["foldFrames"])


def test_unknown_tutorial():
    assert client.get("/api/tutorials/unknown").status_code == 404


def test_confused_guidance_is_independent_of_replay_count():
    request = {"tutorialId": "yacht", "step": 2, "feedbackType": "confused"}
    response = client.post("/api/guidance", json=request)
    assert response.status_code == 200
    guidance = response.json()
    assert guidance["mode"] == "rule_demo"
    assert guidance["suggestedSpeed"] == "slow"
    assert guidance["suggestPreviousStep"] is False
    assert guidance["tutorialId"] == "yacht"
    assert guidance["step"] == 2
    repeated = client.post("/api/guidance", json={**request, "replayCount": 10})
    assert repeated.status_code == 200
    assert repeated.json() == guidance


@pytest.mark.parametrize(
    ("feedback_type", "title", "expected_tip"),
    [
        ("confused", "慢慢看这一折", "和屏幕比一比"),
        ("wrong_fold", "我们一起检查", "找不到折痕"),
        ("troubleshoot_crease", "一起找虚线", "虚线的两头"),
        ("troubleshoot_direction", "看看往哪边折", "顺着虚线"),
    ],
)
def test_guidance_matches_feedback(feedback_type, title, expected_tip):
    response = client.post(
        "/api/guidance",
        json={"tutorialId": "yacht", "step": 2, "feedbackType": feedback_type},
    )
    assert response.status_code == 200
    tutorial = next(t for t in SHARED_TUTORIALS["tutorials"] if t["id"] == "yacht")
    action = tutorial["actions"][1]
    guidance = response.json()
    assert guidance["mode"] == "rule_demo"
    assert guidance["title"] == title
    display_text = " ".join([guidance["title"], guidance["message"], *guidance["tips"]])
    assert "规则演示" not in display_text
    assert not any(term in display_text for term in ("谷折", "山折", "°"))
    assert action["cue"] not in display_text
    assert any(expected_tip in tip for tip in guidance["tips"])
    if feedback_type == "troubleshoot_direction":
        assert tutorial["paper"]["frontName"] in display_text
        assert tutorial["paper"]["backName"] in display_text
        assert ("往前折向自己" if action["foldType"] == "valley" else "往背面折过去") in display_text
    assert guidance["suggestPreviousStep"] == (feedback_type == "wrong_fold")


@pytest.mark.parametrize(
    ("tutorial_id", "step", "expected_status"),
    [("yacht", 0, 400), ("yacht", 8, 400), ("unknown", 1, 404)],
)
def test_invalid_guidance_target(tutorial_id, step, expected_status):
    response = client.post(
        "/api/guidance",
        json={"tutorialId": tutorial_id, "step": step, "feedbackType": "confused"},
    )
    assert response.status_code == expected_status


PNG = b"\x89PNG\r\n\x1a\n"
JPEG = b"\xff\xd8\xff"
WEBP = b"RIFF\x00\x00\x00\x00WEBP"
TEN_MIB = 10 * 1024 * 1024


def upload(filename, data, content_type):
    return client.post("/api/import/diagram", files={"file": (filename, data, content_type)})


@pytest.mark.parametrize(
    ("filename", "data", "content_type"),
    [
        ("diagram.png", PNG, "image/png"),
        ("diagram.jpg", JPEG, "image/jpeg"),
        ("diagram.webp", WEBP, "image/webp"),
    ],
)
def test_accepts_supported_image_headers(filename, data, content_type):
    response = upload(filename, data, content_type)
    assert response.status_code == 200
    result = response.json()
    assert set(result) == {
        "accepted", "mode", "filename", "contentType", "sizeBytes", "width",
        "height", "message", "notice", "nextSteps",
    }
    assert result["accepted"] is True
    assert result["mode"] == "demo_unconfigured"
    assert result["filename"] == filename
    assert result["contentType"] == content_type
    assert result["sizeBytes"] == len(data)
    assert result["width"] is None
    assert result["height"] is None
    assert "未运行图片识别" in result["notice"]


@pytest.mark.parametrize(
    ("data", "content_type"),
    [(PNG, "image/gif"), (JPEG, "image/png"), (b"RIFF1234WAVE", "image/webp")],
)
def test_rejects_invalid_mime_or_signature(data, content_type):
    assert upload("diagram.png", data, content_type).status_code == 400


def test_rejects_empty_upload():
    assert upload("empty.png", b"", "image/png").status_code == 400


@pytest.mark.parametrize(("size", "expected_status"), [(TEN_MIB, 200), (TEN_MIB + 1, 413)])
def test_upload_size_limit(size, expected_status):
    data = PNG + bytes(size - len(PNG))
    assert upload("large.png", data, "image/png").status_code == expected_status
