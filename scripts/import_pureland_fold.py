#!/usr/bin/env python3
"""Convert Hugging Face PurelandFold keyframes to PaperFold's tutorial contract."""
import argparse
from collections import defaultdict
from heapq import heapify, heappop, heappush
import json
from math import dist, hypot
from pathlib import Path
import subprocess

DATASET = "https://datasets-server.huggingface.co/rows?dataset=mayaweiz/PurelandFold&config=default&split=train"
ATTRIBUTION = "PurelandFold (Maya Moriya et al., MIT & Weizmann, CC-BY-4.0)"
OUTPUT = Path(__file__).resolve().parents[1] / "shared" / "tutorials.json"
MODELS = [
    ("yacht", "经典小帆船", "器物", "入门"),
    ("sloth", "懒洋洋小树懒", "动物", "入门"),
    ("bird", "叽喳小鸟", "飞行器", "入门"),
    ("tulip", "优雅郁金香", "自然", "入门"),
    ("fox_head", "立耳小狐狸", "动物", "入门"),
    ("cat", "乖巧小猫咪", "动物", "入门"),
    ("cup", "实用小水杯", "器物", "进阶"),
    ("rabbit_head_v2", "长耳小兔子", "动物", "进阶"),
]
PALETTES = [
    ("浅蓝", "#B9DCF0", "奶油黄", "#F8E9AE"),
    ("浅香芋", "#D8CBEE", "杏桃色", "#F4D6BA"),
    ("浅薄荷", "#BDE6D7", "浅珊瑚", "#F4C2B9"),
    ("浅珊瑚", "#F4C2B9", "浅薄荷", "#BDE6D7"),
    ("杏桃色", "#F4D6BA", "浅蓝", "#B9DCF0"),
]
EPS = 4e-5


def fetch():
    sequences = defaultdict(list)
    offset = 0
    while True:
        page = json.loads(subprocess.check_output([
            "curl", "-fsSL", "--retry", "3", "--max-time", "90",
            f"{DATASET}&offset={offset}&length=100",
        ]))
        for item in page["rows"]:
            row = item["row"]
            sequences[row["sequence"]].append(row)
        offset += len(page["rows"])
        if offset >= page["num_rows_total"]:
            return sequences
        if not page["rows"]:
            raise ValueError("Dataset pagination stopped early")


def area(points):
    return sum(x * v - y * u for (x, y), (u, v) in zip(points, points[1:] + points[:1])) / 2


def point_map(a, b, u, v, flipped):
    """Rigid map of a material edge a→b onto solver edge u→v."""
    dx, dy = b[0] - a[0], b[1] - a[1]
    ex, ey = v[0] - u[0], v[1] - u[1]
    length, folded_length = hypot(dx, dy), hypot(ex, ey)
    dx, dy, ex, ey = dx / length, dy / length, ex / folded_length, ey / folded_length

    def transform(point):
        x, y = point[0] - a[0], point[1] - a[1]
        along = x * dx + y * dy
        across = (dx * y - dy * x) * (-1 if flipped else 1)
        return (u[0] + along * ex - across * ey, u[1] + along * ey + across * ex)

    return transform


def recover_vertex(cp, solver):
    """Recover the single omitted sloth vertex from its incident rigid faces."""
    material, vertices = cp["vertices_coords"], solver["Vf"]
    if len(vertices) != len(material) - 1:
        raise ValueError("Unexpected solver vertex count")
    edges = cp["edges_vertices"]
    candidates = []
    for missing in range(len(material)):
        aligned = vertices[:missing] + [None] + vertices[missing:]
        if any(abs(dist(material[i], material[j]) - dist(aligned[i], aligned[j])) > EPS
               for i, j in edges if missing not in (i, j)):
            continue
        predictions = []
        for face, flipped in zip(cp["faces_vertices"], solver["Ff"]):
            if missing not in face:
                continue
            known = [i for i in face if i != missing]
            i, j = max(((i, j) for i in known for j in known), key=lambda e: dist(*(material[k] for k in e)))
            transform = point_map(material[i], material[j], aligned[i], aligned[j], flipped)
            predictions.append(transform(material[missing]))
        if predictions and all(dist(p, predictions[0]) < EPS for p in predictions):
            aligned[missing] = predictions[0]
            candidates.append(aligned)
    if len(candidates) != 1:
        raise ValueError("Cannot uniquely align the omitted solver vertex")
    return candidates[0]


def layers_for(solver):
    flipped = solver["Ff"]
    outgoing = [set() for _ in flipped]
    incoming = [0 for _ in flipped]
    for first, second, sign in solver["faceOrders"]:
        # Flat-Folder emits +1 when the second face is flipped, -1 otherwise,
        # for an edge directed from the upper face to the lower face.
        low, high = (second, first) if sign == (1 if flipped[second] else -1) else (first, second)
        if high not in outgoing[low]:
            outgoing[low].add(high)
            incoming[high] += 1
    ready = [i for i, degree in enumerate(incoming) if degree == 0]
    heapify(ready)
    layers = [-1] * len(flipped)
    for layer in range(len(flipped)):
        if not ready:
            raise ValueError("Cyclic Flat-Folder face order")
        face = heappop(ready)
        layers[face] = layer
        for other in outgoing[face]:
            incoming[other] -= 1
            if incoming[other] == 0:
                heappush(ready, other)
    return layers


def parse(row):
    cp, solver = (json.loads(row[key]) for key in ("cp.fold", "flat_folder"))
    if not solver["compilation_success"]:
        raise ValueError(f"Flat-Folder failed at {row['sequence']}:{row['step']}")
    vertices = solver["Vf"]
    if len(vertices) != len(cp["vertices_coords"]):
        if (row["sequence"], row["step"]) != ("sloth", 6):
            raise ValueError("Unexpected vertex index mismatch")
        vertices = recover_vertex(cp, solver)
    for face, flipped in zip(cp["faces_vertices"], solver["Ff"], strict=True):
        source = area([cp["vertices_coords"][i] for i in face])
        folded = area([vertices[i] for i in face])
        if abs(abs(source) - abs(folded)) > EPS or (source * folded < 0) != flipped:
            raise ValueError(f"Invalid solver face at {row['sequence']}:{row['step']}")
    return cp, vertices, solver["Ff"], layers_for(solver)


def project(point, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    fraction = ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / (dx * dx + dy * dy)
    return (a[0] + fraction * dx, a[1] + fraction * dy)


def reflect(point, a, b):
    return tuple(2 * p - q for p, q in zip(project(point, a, b), point))


def on_segment(point, a, b):
    return (all(min(x, y) - EPS <= p <= max(x, y) + EPS for p, x, y in zip(point, a, b))
            and (dist(point, project(point, a, b)) < EPS if a != b else dist(point, a) < EPS))


def centroid(points):
    twice_area = 2 * area(points)
    edges = list(zip(points, points[1:] + points[:1]))
    return tuple(sum((a[i] + b[i]) * (a[0] * b[1] - a[1] * b[0]) for a, b in edges)
                 / (3 * twice_area) for i in range(2))


def material_faces(frame):
    cp, vertices, flips, layers = frame
    output = []
    for indices, flipped, layer in zip(cp["faces_vertices"], flips, layers):
        pattern = [cp["vertices_coords"][i] for i in indices]
        folded = [vertices[i] for i in indices]
        i, j = max(((i, j) for i in range(len(indices)) for j in range(i)), key=lambda e: dist(*(pattern[k] for k in e)))
        output.append((pattern, point_map(pattern[i], pattern[j], folded[i], folded[j], flipped), layer))
    return output


def contains(point, polygon):
    x, y = point
    return sum((a[1] > y) != (b[1] > y) and
               x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]
               for a, b in zip(polygon, polygon[1:] + polygon[:1])) % 2 == 1


def edge_changes(before, after):
    def edges(cp):
        for (i, j), assignment, angle in zip(cp["edges_vertices"], cp["edges_assignment"], cp["edges_foldAngle"]):
            if assignment in ("M", "V") and angle:
                yield cp["vertices_coords"][i], cp["vertices_coords"][j], angle

    old, new = list(edges(before)), list(edges(after))

    def changed(source, target):
        return [(a, b, angle) for a, b, angle in source
                if not any(ang == angle and on_segment(a, c, d) and on_segment(b, c, d)
                           for c, d, ang in target)]

    return changed(new, old), changed(old, new)


def material_partition(frames):
    """Cut the source sheet along every crease so panels retain IDs across steps."""
    cp = frames[0][0]
    panels = [[tuple(cp["vertices_coords"][i]) for i in face] for face in cp["faces_vertices"]]
    for cp, *_ in frames:
        for (i, j), assignment in zip(cp["edges_vertices"], cp["edges_assignment"]):
            if assignment == "B":
                continue
            a, b = cp["vertices_coords"][i], cp["vertices_coords"][j]
            length = dist(a, b)
            if length < EPS:
                continue
            dx, dy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
            divided = []
            for panel in panels:
                distances = [dx * (y - a[1]) - dy * (x - a[0]) for x, y in panel]
                if min(distances) >= -EPS or max(distances) <= EPS or any(
                    max(a[axis], b[axis]) < min(p[axis] for p in panel) - EPS or
                    min(a[axis], b[axis]) > max(p[axis] for p in panel) + EPS
                    for axis in range(2)
                ):
                    divided.append(panel)
                    continue
                positive, negative = [], []
                for k, point in enumerate(panel):
                    following = (k + 1) % len(panel)
                    d, e = distances[k], distances[following]
                    if d >= 0:
                        positive.append(point)
                    if d <= 0:
                        negative.append(point)
                    if d * e < 0:
                        t = d / (d - e)
                        crossing = tuple(x + t * (y - x) for x, y in zip(point, panel[following]))
                        positive.append(crossing)
                        negative.append(crossing)
                divided.extend((positive, negative))
            panels = divided
    return panels


def polygon_edges(polygon):
    return zip(polygon, polygon[1:] + polygon[:1])


def segment_overlap(a, b, c, d):
    length = dist(a, b)
    if length <= EPS or any(dist(p, project(p, a, b)) > EPS for p in (c, d)):
        return None
    direction = tuple((y - x) / length for x, y in zip(a, b))
    start, end = sorted(sum((x - y) * u for x, y, u in zip(p, a, direction)) for p in (c, d))
    start, end = max(0, start), min(length, end)
    if end - start > EPS:
        return tuple(tuple(x + t * u for x, u in zip(a, direction)) for t in (start, end))


def panel_seams(panels):
    for i, panel in enumerate(panels):
        for j in range(i):
            for a, b in polygon_edges(panel):
                for c, d in polygon_edges(panels[j]):
                    edge = segment_overlap(a, b, c, d)
                    if edge is not None:
                        yield j, i, edge


def frame_hinges(source, seams, owners, material, normalize):
    cp, vertices, flips, _ = source
    incidence = defaultdict(list)
    for index, face in enumerate(cp["faces_vertices"]):
        for a, b in polygon_edges(face):
            incidence[tuple(sorted((a, b)))].append(index)

    shared = defaultdict(list)
    angles = cp.get("edges_foldAngle", [None] * len(cp["edges_vertices"]))
    for (u, v), assignment, angle in zip(cp["edges_vertices"], cp["edges_assignment"], angles, strict=True):
        faces = incidence[tuple(sorted((u, v)))]
        if assignment == "B" or len(faces) != 2:
            continue
        a, b = faces
        if assignment in ("M", "V") and (angle or flips[a] != flips[b]):
            kind = "folded"
        elif assignment == "F" or angle == 0 or flips[a] == flips[b]:
            kind = "flat"
        else:
            continue
        start, end = cp["vertices_coords"][u], cp["vertices_coords"][v]
        shared[(a, b)].append((start, end, kind, vertices[u], vertices[v]))

    hinges = []
    for i, j, (a, b) in seams:
        owner_a, owner_b = owners[i], owners[j]
        if owner_a == owner_b:
            # Later crease lines also partition earlier frames into playback panels.
            transform = material[owner_a][1]
            connections = [((transform(a), transform(b)), "flat")]
        else:
            connections = []
            for c, d, kind, u, v in shared[tuple(sorted((owner_a, owner_b)))]:
                overlap = segment_overlap(c, d, a, b)
                if overlap is not None:
                    # Preserve Vf endpoints and interpolate any panel split along the source edge.
                    fractions = [dist(c, p) / dist(c, d) for p in overlap]
                    points = [tuple(x + t * (y - x) for x, y in zip(u, v)) for t in fractions]
                    connections.append((points, kind))
        for edge, kind in connections:
            hinges.append(dict(faceA=f"panel-{i}", faceB=f"panel-{j}",
                               edge=list(map(normalize, edge)), kind=kind))
    return hinges


def frame_on_partition(source, panels, seams, normalize, reverse):
    _, _, flips, _ = source
    material = material_faces(source)
    faces, panel_owners = [], []
    for index, panel in enumerate(panels):
        center = centroid(panel)
        owners = [i for i, (polygon, _, _) in enumerate(material) if contains(center, polygon)]
        if not owners:
            owners = [i for i, (polygon, _, _) in enumerate(material)
                      if any(on_segment(center, a, b) for a, b in zip(polygon, polygon[1:] + polygon[:1]))]
        if not owners:
            raise ValueError(f"Panel {index} falls outside a source frame")
        owner = owners[0]
        panel_owners.append(owner)
        _, transform, layer = material[owner]
        points = panel if area(panel) < 0 else panel[::-1]
        faces.append((layer, dict(id=f"panel-{index}", vertices=[normalize(transform(v)) for v in points],
                                  faceUp=flips[owner] == reverse)))
    faces.sort(key=lambda entry: entry[0])
    return ([dict(face, layer=layer) for layer, (_, face) in enumerate(faces)],
            frame_hinges(source, seams, panel_owners, material, normalize))


def paper_region(point, faces):
    xs, ys = zip(*(vertex for face in faces for vertex in face["vertices"]))
    x = (point[0] - min(xs)) / (max(xs) - min(xs))
    y = (point[1] - min(ys)) / (max(ys) - min(ys))
    horizontal = "左" if x < 0.5 else "右"
    vertical = "上" if y < 0.5 else "下"
    x_distance, y_distance = min(x, 1 - x), min(y, 1 - y)
    # The moving point is a flap centroid, so use the outer thirds to identify corners.
    if max(x_distance, y_distance) <= 1 / 3 + EPS:
        return f"{horizontal}{vertical}角"
    return f"{horizontal if x_distance < y_distance else vertical}边"


def movement_direction(start, end):
    dx, dy = (target - source for source, target in zip(start, end))
    # Use eight screen directions with equal 45-degree sectors. Screen Y increases downward.
    diagonal_threshold = 2 ** 0.5 - 1
    horizontal = "右" if dx > 0 else "左"
    vertical = "下" if dy > 0 else "上"
    if abs(dy) <= abs(dx) * diagonal_threshold:
        return horizontal
    if abs(dx) <= abs(dy) * diagonal_threshold:
        return vertical
    return horizontal + vertical


def describe_transition(before, after, old_frame, new_frame, normalize, step):
    added, removed = edge_changes(before[0], after[0])
    old_material = material_faces(before)
    new_by_id = {face["id"]: face for face in new_frame["faces"]}
    pairs = []
    for face in old_frame["faces"]:
        target = new_by_id.get(face["id"])
        if target and len(target["vertices"]) == len(face["vertices"]):
            pairs.extend(zip(face["vertices"], target["vertices"]))
    changed = [(p, q) for p, q in pairs if dist(p, q) > EPS]

    candidates = []
    for a, b, angle in added or removed:
        middle = tuple((x + y) / 2 for x, y in zip(a, b))
        maps = [transform for polygon, transform, _ in old_material
                if contains(middle, polygon) or any(on_segment(middle, c, d)
                   for c, d in zip(polygon, polygon[1:] + polygon[:1]))]
        for transform in maps:
            start, end = normalize(transform(a)), normalize(transform(b))
            if dist(start, end) > EPS:
                candidates.append((start, end, "valley" if angle > 0 else "mountain"))

    # A rigid reflection can also identify the hinge when edge IDs were split.
    for p, q in changed:
        x, y = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2
        candidates.append(((x, y), (x + p[1] - q[1], y + q[0] - p[0]), "valley"))

    kind = "unfold" if removed and not added else "fold"
    moving_ids = []
    best = None
    for start, end, fold_type in candidates:
        moving = []
        valid = True
        for face in old_frame["faces"]:
            target = new_by_id.get(face["id"])
            points = face["vertices"]
            if not target or len(points) != len(target["vertices"]):
                valid = False
                break
            if all(dist(p, q) < EPS for p, q in zip(points, target["vertices"])):
                continue
            if face["faceUp"] == target["faceUp"] or any(
                dist(reflect(p, start, end), q) > EPS for p, q in zip(points, target["vertices"])
            ):
                valid = False
                break
            moving.append(face)
        if valid and moving and len(old_frame["faces"]) == len(new_frame["faces"]):
            best = (start, end, fold_type)
            moving_ids = [face["id"] for face in moving]
            if len(moving) == len(old_frame["faces"]):
                kind = "flip"
            break

    if best is None:
        raise ValueError(f"Step {step} is not a verified rigid fold, unfold or flip")

    start, end, fold_type = best
    moving_faces = [face for face in old_frame["faces"] if face["id"] in moving_ids]
    centroids = [(centroid(face["vertices"]), abs(area(face["vertices"]))) for face in moving_faces]
    total = sum(weight for _, weight in centroids)
    sample = tuple(sum(point[i] * weight for point, weight in centroids) / total for i in range(2))
    if dist(sample, project(sample, start, end)) < EPS:
        sample = max(centroids, key=lambda item: item[1])[0]

    if kind in ("fold", "unfold"):
        votes = []
        for moving in moving_faces:
            # For unfolding, the source overlap tells which way the flap can lift.
            comparison = new_by_id[moving["id"]] if kind == "fold" else moving
            center = centroid(comparison["vertices"])
            reference = new_frame if kind == "fold" else old_frame
            for other in reference["faces"]:
                if other["id"] not in moving_ids and contains(center, other["vertices"]):
                    votes.append(comparison["layer"] > other["layer"])
        if votes:
            fold_type = "valley" if sum(votes) * 2 >= len(votes) else "mountain"
    crease = {"start": start, "end": end}
    target = reflect(sample, start, end)
    if kind == "flip":
        short = "把整张纸翻个面"
        instruction = "双手拿住纸的两边，翻到另一面朝上。"
        cue, hint = "拿住整张纸的两边", "翻好后比一比屏幕上的纸角。"
    else:
        region = paper_region(sample, old_frame["faces"])
        direction = movement_direction(sample, target)
        flap = f"{region}的纸片"
        cue = f"找到{flap}"
        if kind == "unfold":
            short = f"把{flap}向{direction}展开"
            instruction = f"捏住刚折过的{flap}，沿着虚线向{direction}方展开，把纸片铺平。"
            hint = "沿原来的折痕打开，看看纸片展开后的位置。"
        else:
            fold_motion = "往前折" if fold_type == "valley" else "往后折"
            short = f"把{region}往{direction}折"
            instruction = f"捏住{flap}，沿虚线{fold_motion}向{direction}方，压平折痕。"
            hint = "先把纸片折到屏幕示意的位置，再用手指压平折痕。"
    transition = dict(kind=kind, crease=crease, foldType=fold_type, angleDeg=180, movingFaceIds=moving_ids)
    action = dict(step=step, id=f"fold-{step}", foldType=fold_type, crease=crease, angleDeg=180,
                  movingPoint=sample, targetPoint=target, shortInstruction=short,
                  instruction=instruction, cue=cue, hint=hint)
    return transition, action


def display_poses(frames):
    """Restore camera-facing flips that Flat-Folder's fixed first-face gauge omits."""
    poses = [(1, 0, None)]
    for before, after in zip(frames, frames[1:]):
        sign, offset, _ = poses[-1]
        axis = None
        added, removed = edge_changes(before[0], after[0])
        if (len(before[1]) == len(after[1]) and before[3] != after[3]
                and all(dist(a, b) < EPS for a, b in zip(before[1], after[1]))
                and added and all(
                    any(angle == -other and on_segment(a, c, d) and on_segment(b, c, d)
                        for c, d, other in target)
                    for source, target in ((added, removed), (removed, added))
                    for a, b, angle in source
                )):
            ys = [y for _, y in before[1]]
            axis = sign * (min(ys) + max(ys)) / 2 + offset
            sign, offset = -sign, 2 * axis - offset
        poses.append((sign, offset, axis))
    return poses


def same_frame(before, after):
    previous = {face["id"]: face for face in before}
    return all(face["faceUp"] == previous[face["id"]]["faceUp"]
               and all(dist(a, b) < EPS for a, b in zip(face["vertices"], previous[face["id"]]["vertices"]))
               for face in after)


def make_tutorial(rows, index, model):
    name, title, category, difficulty = model
    ordered = sorted(rows, key=lambda row: row["step"])
    if [row["step"] for row in ordered] != list(range(1, len(ordered) + 1)):
        raise ValueError(f"Missing or duplicate steps in {name}")
    source_frames = [parse(row) for row in ordered]
    poses = display_poses(source_frames)
    panels = material_partition(source_frames)
    seams = list(panel_seams(panels))
    display_frames = []
    points = []
    for source, (sign, offset, _) in zip(source_frames, poses):
        def display(point):
            return (point[0], sign * point[1] + offset)

        faces, hinges = frame_on_partition(source, panels, seams, display, sign < 0)
        display_frames.append((faces, hinges))
        points.extend(map(display, source[1]))
        points.extend(point for face in faces for point in face["vertices"])
    xs, ys = zip(*points)
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    scale = 1.8 / max(max(xs) - min(xs), max(ys) - min(ys))

    def normalization(sign, offset):
        def normalize(point):
            # The dataset uses Cartesian +Y up (its CP SVG flips Y).
            return (round((point[0] - cx) * scale, 11), round((cy - sign * point[1] - offset) * scale, 11))
        return normalize

    frames, actions = [], []
    previous = previous_normalize = None
    normalize_display = normalization(1, 0)
    for source, pose, (faces, hinges) in zip(source_frames, poses, display_frames):
        sign, offset, flip_axis = pose
        normalize = normalization(sign, offset)
        for face in faces:
            face["vertices"] = list(map(normalize_display, face["vertices"]))
        for hinge in hinges:
            hinge["edge"] = [tuple(round(x, 6) for x in normalize_display(p)) for p in hinge["edge"]]
        frame = {"faces": faces, "hinges": hinges}
        if frames and flip_axis is None and same_frame(frames[-1]["faces"], faces):
            continue
        if frames:
            transition, action = describe_transition(
                previous, source, frames[-1], frame, previous_normalize, len(frames),
            )
            if flip_axis is not None and transition["kind"] != "flip":
                raise ValueError(f"Restored flip does not match a rigid reflection in {name}")
            moving = set(transition["movingFaceIds"])
            previous_faces = {face["id"]: face for face in frames[-1]["faces"]}
            for face in faces:
                if face["id"] not in moving:
                    # Remove the solver's sub-tolerance drift from stationary panels.
                    face["vertices"] = previous_faces[face["id"]]["vertices"]
            frame["transition"] = transition
            actions.append(action)
        frames.append(frame)
        previous, previous_normalize = source, normalize
    if not 3 <= len(actions) <= 8:
        raise ValueError(f"Expected 3–8 steps in {name}, got {len(actions)}")
    front_name, front, back_name, back = PALETTES[index % len(PALETTES)]
    return dict(id=name, title=title, subtitle=f"用一张方纸折出{title}", category=category,
                difficulty=difficulty,
                estimatedMinutes=max(2, len(actions) + 1), is3D=False, attribution=ATTRIBUTION,
                paper=dict(shape="square", size=15, frontColor=front, backColor=back,
                           frontName=front_name, backName=back_name),
                actions=actions, finishMarks=[], foldFrames=frames)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=OUTPUT)
    args = parser.parse_args()
    sequences = fetch()
    tutorials = [make_tutorial(sequences[model[0]], index, model) for index, model in enumerate(MODELS)]
    content = json.dumps({"version": "purelandfold-1", "tutorials": tutorials},
                         ensure_ascii=False, indent=2, allow_nan=False)
    args.output.write_text(content + "\n", encoding="utf-8")
    for tutorial in tutorials:
        frames = tutorial["foldFrames"]
        counts = {kind: sum(h["kind"] == kind for frame in frames for h in frame["hinges"])
                  for kind in ("folded", "flat")}
        print(f"{tutorial['id']}: {len(frames)} frames, {counts['folded']} folded, {counts['flat']} flat")


if __name__ == "__main__":
    main()
