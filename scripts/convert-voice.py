"""Build only. Prepare a compact multi-speaker Piper model for the Vietnamese lexicon."""
import json
import sys
from pathlib import Path

import onnx
from onnxruntime.quantization import QuantType, quantize_dynamic

root = Path(sys.argv[1])
config = json.loads((root / "voice.json").read_text(encoding="utf-8"))
if (config["num_speakers"], config["audio"]["sample_rate"], config["espeak"]["voice"]) != (5, 22050, "vi"):
    raise ValueError("Incompatible Vietnamese voice configuration")
model = onnx.load(root / "voice.onnx", load_external_data=False)
if any(onnx.external_data_helper.uses_external_data(t) for t in model.graph.initializer):
    raise ValueError("Expected a self-contained model")
if not any(x.name == "sid" for x in model.graph.input):
    raise ValueError("Missing speaker input")
onnx.helper.set_model_props(model, {
    "model_type": "vits", "comment": "piper", "language": "Vietnamese",
    "voice": "vi", "version": "1", "has_espeak": "1", "has_g2pw": "0",
    "n_speakers": "5", "sample_rate": "22050",
})
out = root / "out"
with (out / "tokens.txt").open("w", encoding="utf-8", newline="\n") as tokens:
    for symbol, token in config["phoneme_id_map"].items():
        if len(symbol) != 1 or symbol in ("\r", "\n"):
            continue
        number = token[0] if isinstance(token, list) else token
        tokens.write(f"{symbol} {int(number)}\n")
onnx.save(model, root / "speaker.onnx")
target = out / "model.onnx"
quantize_dynamic(str(root / "speaker.onnx"), str(target), weight_type=QuantType.QUInt8)
onnx.checker.check_model(str(target))
print("Vietnamese voice INT8, bytes", target.stat().st_size)
