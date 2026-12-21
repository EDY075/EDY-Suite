"""Constrói um único adaptador com média dos ajustes LoRA de duas rodadas."""
from argparse import ArgumentParser
from hashlib import sha256
import json
from pathlib import Path
import torch
from safetensors.torch import load_file, save_file


def read(directory, name):
    return json.loads((directory / name).read_text(encoding="utf-8"))


def write(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def digest(directory):
    return sha256((directory / "adapter_model.safetensors").read_bytes()).hexdigest()


def compose(previous, candidate, output):
    if output.exists():
        raise FileExistsError("Escolha um diretório de saída livre.")
    cfg = read(candidate, "adapter_config.json")
    older = read(previous, "adapter_config.json")
    for data in (cfg, older):
        data["target_modules"] = sorted(data["target_modules"])
    areas = read(candidate, "areas.json")
    if (older != cfg or areas != read(previous, "areas.json")
            or cfg["base_model_name_or_path"] != "Qwen/Qwen2.5-0.5B-Instruct"
            or cfg["task_type"] != "SEQ_CLS" or cfg["peft_type"] != "LORA"
            or cfg["r"] != 8 or cfg["lora_alpha"] != 16
            or cfg["target_modules"] != ["q_proj", "v_proj"]
            or any(cfg[key] for key in ("use_rslora", "use_dora", "rank_pattern", "alpha_pattern"))):
        raise ValueError("Os adaptadores devem seguir a mesma configuração da Suite.")

    left, right = (load_file(d / "adapter_model.safetensors") for d in (previous, candidate))
    if left.keys() != right.keys() or not left:
        raise ValueError("Camadas incompatíveis.")
    combined = {}
    for name, a in left.items():
        b = right[name]
        if a.shape != b.shape or a.dtype != b.dtype:
            raise ValueError("Dimensões ou tipos incompatíveis.")
        if name.endswith(".lora_A.weight") and a.shape[0] == cfg["r"]:
            value = torch.cat([a, b], dim=0)
        elif name.endswith(".lora_B.weight") and a.shape[1] == cfg["r"]:
            value = torch.cat([a, b], dim=1)
        elif name.endswith(".score.weight") and a.shape[0] == len(areas["areas"]):
            value = (a + b) / 2
        else:
            raise ValueError("Camada desconhecida.")
        if not torch.isfinite(value).all():
            raise ValueError("Pesos inválidos.")
        combined[name] = value
    # Dobrar o posto preservando alpha divide por dois o fator alpha/r.
    cfg["r"] *= 2
    output.mkdir(parents=True, exist_ok=False)
    write(output / "adapter_config.json", cfg)
    write(output / "areas.json", areas)
    save_file(combined, output / "adapter_model.safetensors", metadata={"format": "pt"})
    (output / "README.md").write_text(
        "# EDY Suite · classificação de intenção\n\n"
        "Média de dois ajustes LoRA sobre Qwen2.5-0.5B-Instruct. "
        "Cada ajuste contribui com metade da variação de pesos. "
        "Consulte docs/modelo.md no projeto para reprodução, métricas e limites.\n",
        encoding="utf-8",
    )
    write(output / "composition.json", {
        "previous_sha256": digest(previous), "candidate_sha256": digest(candidate),
        "combined_sha256": digest(output), "weight_per_input": 0.5,
        "rank": cfg["r"], "alpha": cfg["lora_alpha"],
        "parameters": sum(v.numel() for v in combined.values()),
    })


if __name__ == "__main__":
    parser = ArgumentParser(description=__doc__)
    for arg in ("previous", "candidate", "output"):
        parser.add_argument(arg, type=Path)
    opts = parser.parse_args()
    compose(opts.previous, opts.candidate, opts.output)
