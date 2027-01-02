# Writes piano/weights.bin from the Transkun 2.0 model (MIT, github.com/Yujia-Yan/Transkun), which
# piano/src/lib.rs runs. Needed again only for a new version of the model:
#   pip download transkun==2.0.1 --no-deps, unzip it, pip install torch, then
#   python3 scripts/piano-weights.py transkun/pretrained/2.0.pt
# Large arrays are kept as two bytes for each weight, with a scale for each row, and small ones as 32-bit numbers.
import sys
import numpy as np, torch

state = torch.load(sys.argv[1], map_location="cpu", weights_only=False)
state = state.get("best_state_dict") or state["state_dict"]
with open("piano/weights.bin", "wb") as out:
    for name, value in state.items():
        if name.endswith(("freq2mels", ".win")):
            continue  # worked out again by the program
        value = value.float().numpy()
        if name.endswith("proj_weight"):
            value = value.T  # rows are outputs everywhere
        if value.ndim < 2 or value.size <= 4000:
            out.write(value.astype("<f4").tobytes())
            continue
        rows = value.reshape(len(value), -1)
        scale = np.abs(rows).max(1) / 32767 + 1e-12
        out.write(scale.astype("<f4").tobytes())
        out.write(np.rint(rows / scale[:, None]).astype("<i2").tobytes())
