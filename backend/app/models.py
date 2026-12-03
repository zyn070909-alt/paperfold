from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

NonEmptyText = Annotated[str, Field(min_length=1)]
PositiveNumber = Annotated[float, Field(gt=0)]
Point = tuple[float, float]


class TutorialModel(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class PaperConfig(TutorialModel):
    shape: Literal["square", "diamond"]
    size: PositiveNumber
    frontColor: NonEmptyText
    backColor: NonEmptyText
    frontName: NonEmptyText
    backName: NonEmptyText


class Crease(TutorialModel):
    start: Point
    end: Point


class FoldAction(TutorialModel):
    step: Annotated[int, Field(ge=1)]
    id: NonEmptyText
    foldType: Literal["valley", "mountain"]
    angleDeg: Annotated[float, Field(gt=0, le=180)] | None = None
    layerScope: Literal["all", "top", "bottom", "topHalf", "bottomHalf"] | None = None
    crease: Crease
    movingPoint: Point
    targetPoint: Point
    shortInstruction: NonEmptyText
    instruction: NonEmptyText
    cue: NonEmptyText
    hint: NonEmptyText


class FinishMark(TutorialModel):
    type: Literal["eye", "nose", "mouth", "whisker", "dot"]
    x: float
    y: float
    radius: PositiveNumber | None = None
    x2: float | None = None
    y2: float | None = None
    color: NonEmptyText


class FoldFrameFace(TutorialModel):
    id: NonEmptyText
    vertices: Annotated[list[Point] | list[tuple[float, float, float]], Field(min_length=3)]
    layer: int
    faceUp: bool
    isMoving: bool | None = None


class FoldFrameTransition(TutorialModel):
    kind: Literal["fold", "unfold", "flip", "morph"]
    crease: Crease | None = None
    foldType: Literal["valley", "mountain"] | None = None
    angleDeg: Annotated[float, Field(gt=0, le=180)] | None = None
    movingFaceIds: list[str] | None = None


class FoldHinge(TutorialModel):
    faceA: NonEmptyText
    faceB: NonEmptyText
    edge: tuple[Point, Point]
    kind: Literal["folded", "flat"]


class FoldFrame(TutorialModel):
    hinges: list[FoldHinge] | None = None
    faces: Annotated[list[FoldFrameFace], Field(min_length=1)]
    transition: FoldFrameTransition | None = None


class Tutorial(TutorialModel):
    id: NonEmptyText
    title: NonEmptyText
    subtitle: NonEmptyText
    difficulty: Literal["入门", "进阶", "挑战"]
    is3D: bool | None = None
    category: str | None = None
    estimatedMinutes: Annotated[int, Field(ge=1)]
    paper: PaperConfig
    attribution: str | None = None
    foldFrames: list[FoldFrame] | None = None
    actions: list[FoldAction]
    finishMarks: list[FinishMark]

    @model_validator(mode="after")
    def validate_frame_count(self):
        if self.foldFrames is not None:
            if len(self.foldFrames) != len(self.actions) + 1:
                raise ValueError("foldFrames must contain one initial frame and one frame per action")
        elif not self.actions:
            raise ValueError("A tutorial without foldFrames must contain an action")
        return self


class TutorialCollection(TutorialModel):
    version: NonEmptyText
    tutorials: Annotated[list[Tutorial], Field(min_length=1)]


class GuidanceRequest(BaseModel):
    tutorialId: str
    step: Annotated[int, Field(strict=True)]
    feedbackType: Literal[
        "confused", "wrong_fold", "troubleshoot_crease", "troubleshoot_direction"
    ]
    replayCount: Annotated[int, Field(strict=True)] = 0


class GuidanceResponse(BaseModel):
    mode: Literal["rule_demo"]
    tutorialId: str
    step: int
    title: str
    message: str
    tips: list[str]
    suggestedSpeed: Literal["slow", "normal"]
    suggestPreviousStep: bool


class DiagramImportResponse(BaseModel):
    accepted: bool
    mode: Literal["demo_unconfigured"]
    filename: str
    contentType: str
    sizeBytes: int
    width: int | None
    height: int | None
    message: str
    notice: str
    nextSteps: list[str]
