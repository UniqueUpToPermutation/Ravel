# Writes web/pitch-weights.js from the SwiftF0 model (MIT, github.com/lars76/swift-f0), which
# web/pitch.js runs. Needed again only for a new version of the model:
#   pip download swift-f0==0.3.0 --no-deps, unzip it, pip install onnx, then
#   python3 scripts/pitch-weights.py swift_f0/model.onnx
import base64, sys
import numpy as np, onnx
from onnx import numpy_helper

graph = onnx.load(sys.argv[1]).graph
values = {i.name: numpy_helper.to_array(i) for i in graph.initializer}
parts = []
for node in graph.node:  # the three filter banks come first, each as places and values
    if node.op_type == "ScatterElements":
        parts += [values[node.input[1]], values[node.input[2]]]
for node in graph.node:  # then the layers in the order they run
    if node.op_type == "Conv":
        parts += [values[node.input[1]], values[node.input[2]]]
flat = np.concatenate([p.astype("<f4").ravel() for p in parts])
with open("web/pitch-weights.js", "w") as out:
    out.write("// Made by scripts/pitch-weights.py from SwiftF0 0.3.0, (c) 2025-2026 Lars Nieradzik, MIT license: see pitch-LICENSE.md.\n")
    out.write(f"// Sizes: {[int(p.size) for p in parts]}\n")
    out.write('var PITCH_WEIGHTS = "' + base64.b64encode(flat.tobytes()).decode() + '";\n')
    out.write('if (typeof module !== "undefined") module.exports = PITCH_WEIGHTS;\n')
