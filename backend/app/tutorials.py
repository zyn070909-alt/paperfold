import re
from functools import lru_cache
from pathlib import Path

from .models import GuidanceRequest, GuidanceResponse, Tutorial, TutorialCollection

TUTORIALS_PATH = Path(__file__).resolve().parents[2] / "shared" / "tutorials.json"

FEEDBACK_COPY = {
    "confused": ("慢慢看这一折", "别着急，看看哪块纸动了。我们一步步来！"),
    "troubleshoot_crease": ("一起找虚线", "看看屏幕，跟着虚线折。"),
    "troubleshoot_direction": ("看看往哪边折", "先轻轻打开，再看看该往哪边折。"),
    "wrong_fold": ("我们一起检查", "看看屏幕上刚开始的样子，和手里的纸比一比。"),
}


@lru_cache(maxsize=1)
def list_tutorials() -> TutorialCollection:
    return TutorialCollection.model_validate_json(TUTORIALS_PATH.read_bytes())


def get_tutorial(tutorial_id: str) -> Tutorial | None:
    return next(
        (tutorial for tutorial in list_tutorials().tutorials if tutorial.id == tutorial_id),
        None,
    )


def build_guidance(req: GuidanceRequest) -> GuidanceResponse:
    tutorial = get_tutorial(req.tutorialId)
    if tutorial is None:
        raise LookupError("教程不存在。")
    if not 1 <= req.step <= len(tutorial.actions):
        raise ValueError("步骤超出教程范围。")

    action = tutorial.actions[req.step - 1]
    feedback_type = req.feedbackType
    title, message = FEEDBACK_COPY[feedback_type]
    if feedback_type == "confused":
        moves = [part.strip() for part in re.split(r"[，。；、！？]+", action.hint) if part.strip()]
        tips = [f"{index}. {move}" for index, move in enumerate(
            ["先看哪块纸亮了。", *moves, "和屏幕比一比，看看纸边和纸角。"], start=1
        )]
    elif feedback_type == "troubleshoot_crease":
        tips = ["用手指在纸上指一指虚线的两头。", "捏住发光的纸边，顺着虚线慢慢折。"]
    elif feedback_type == "troubleshoot_direction":
        direction = "往前折向自己" if action.foldType == "valley" else "往背面折过去"
        tips = [
            f"看看纸的颜色。正面是{tutorial.paper.frontName}，背面是{tutorial.paper.backName}。",
            f"顺着虚线{direction}。",
        ]
    else:
        tips = ["不知道从哪儿折？点「找不到折痕」。", "不知道往哪边折？试试「折反方向了」。"]

    return GuidanceResponse(
        mode="rule_demo",
        tutorialId=tutorial.id,
        step=action.step,
        title=title,
        message=message,
        tips=tips,
        suggestedSpeed="slow",
        suggestPreviousStep=req.step > 1 and req.feedbackType == "wrong_fold",
    )
