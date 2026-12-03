from fastapi import FastAPI, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from .models import (
    DiagramImportResponse,
    GuidanceRequest,
    GuidanceResponse,
    Tutorial,
    TutorialCollection,
)
from .tutorials import build_guidance, get_tutorial, list_tutorials

app = FastAPI(title="PaperFold API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

MAX_DIAGRAM_BYTES = 10 * 1024 * 1024
IMAGE_SIGNATURES = {
    "image/png": b"\x89PNG\r\n\x1a\n",
    "image/jpeg": b"\xff\xd8\xff",
    "image/webp": b"RIFF",
}


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok", "version": app.version}


@app.get("/api/tutorials", response_model_exclude_none=True)
def tutorials() -> TutorialCollection:
    return list_tutorials()


@app.get("/api/tutorials/{tutorial_id}", response_model_exclude_none=True)
def tutorial_detail(tutorial_id: str) -> Tutorial:
    tutorial = get_tutorial(tutorial_id)
    if tutorial is None:
        raise HTTPException(status_code=404, detail="教程不存在。")
    return tutorial


@app.post("/api/guidance")
def guidance(req: GuidanceRequest) -> GuidanceResponse:
    try:
        return build_guidance(req)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/import/diagram")
async def import_diagram(file: UploadFile) -> DiagramImportResponse:
    content_type = file.content_type or ""
    signature = IMAGE_SIGNATURES.get(content_type)
    if signature is None:
        raise HTTPException(status_code=400, detail="仅支持 PNG、JPEG 或 WebP 图片。")

    size = file.size
    if size is None:
        size = len(await file.read(MAX_DIAGRAM_BYTES + 1))
        await file.seek(0)
    if size > MAX_DIAGRAM_BYTES:
        raise HTTPException(status_code=413, detail="图片大小不能超过 10 MB。")
    if size == 0:
        raise HTTPException(status_code=400, detail="图片文件为空。")

    header = await file.read(12)
    if not header.startswith(signature) or (
        content_type == "image/webp" and header[8:12] != b"WEBP"
    ):
        raise HTTPException(status_code=400, detail="文件头与声明的图片格式不匹配。")

    return DiagramImportResponse(
        accepted=True,
        mode="demo_unconfigured",
        filename=file.filename or "",
        contentType=content_type,
        sizeBytes=size,
        width=None,
        height=None,
        message="图片格式标记和大小已通过校验。",
        notice="V0.1 尚未配置多模态视觉大模型密钥，未运行图片识别，也未生成折纸步骤。",
        nextSteps=["可先使用内置教程练习折纸。"],
    )
