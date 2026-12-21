"""Roteador de intenções da EDY Suite. Execução local e sem rede."""
import json
import math
import os
from pathlib import Path
import random
import sys
import time
import unicodedata

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache"
HERE = ROOT / "ai"
BASE = CACHE / "qwen"
OUTPUT = HERE
ADAPTER = OUTPUT / "adapter"
os.environ.update(HF_HOME=str(CACHE / "ai-hf"), HF_HUB_OFFLINE="1",
                  HF_HUB_DISABLE_TELEMETRY="1", TOKENIZERS_PARALLELISM="false")
sys.stdout.reconfigure(encoding="utf-8")
sys.stdin.reconfigure(encoding="utf-8", errors="replace")

import torch
from transformers import AutoModelForSequenceClassification, AutoTokenizer, set_seed
from peft import LoraConfig, PeftModel, get_peft_model
if __package__:
    from .smoke import CHECKS
else:
    from smoke import CHECKS

AREAS = ("sales", "wms", "tms", "fiscal", "lab", "bi", "connect", "flow", "helpdesk")
PROBES = [
    ("Onde estão os coletores na prateleira?", "wms"),
    ("Quais encomendas já chegaram?", "tms"),
]
SEED = 741
PEAK_LR = 0.00035
REFERENCE = False
EPOCHS = 5
BATCH = 16
MAX_LEN = 64
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
DTYPE = torch.bfloat16 if DEVICE == "cuda" else torch.float32
REVISION = "7ae557604adf67be50417f59c2c2f167def9a775"


def log(message):
    print(message, file=sys.stderr, flush=True)


def load_dataset(name):
    data = json.loads((HERE / (name + ".json")).read_text(encoding="utf-8"))
    if set(data) != set(AREAS):
        raise ValueError("Áreas inválidas")
    for group in data.values():
        if not isinstance(group, list) or not group or not all(
            isinstance(q, str) and q.strip() for q in group
        ):
            raise ValueError("Frases inválidas")
    return [(s, i) for i, label in enumerate(AREAS) for s in data[label]]


def training_data():
    prefixes = ("Como faço para ", "Quero ", "Preciso ", "Onde posso ", "Você consegue ")
    prompts = load_dataset("prompts")
    variants = load_dataset("variations")
    operations = load_dataset("operations")
    if not REFERENCE:
        operations += load_dataset("contexts")
    return prompts + variants + operations + [
        (("Abrir " if i % 2 else "Onde fica ") + text, label)
        for i, (text, label) in enumerate(variants) if not text.endswith(("?", "."))
    ] + [
        (prefixes[i % len(prefixes)] + text + "?", label)
        for i, (text, label) in enumerate(prompts)
    ] + [
        (unicodedata.normalize("NFD", text.lower()).encode("ascii", "ignore").decode() + " agora", label)
        for text, label in prompts + variants + operations
    ]


def verify_split():
    def key(text):
        text = unicodedata.normalize("NFD", text.casefold())
        return "".join(c for c in text if c.isalnum())

    classes = {}
    for text, label in training_data():
        phrase = key(text)
        if classes.setdefault(phrase, label) != label:
            raise ValueError("Rótulos conflitantes no treino.")
    seen = set(classes)
    for dataset in ("validation", "holdout", "field-check", "pilot-check", "release-check"):
        items = load_dataset(dataset)
        keys = {key(s) for s, _ in items}
        if len(keys) != len(items) or keys & seen:
            raise ValueError("Exemplos sobrepostos entre treino, validação e teste.")
        seen.update(keys)
    probes = [key(s) for s, _ in PROBES + CHECKS]
    if len(probes) != len(set(probes)) or set(probes) & seen:
        raise ValueError("Verificações de seleção sobrepostas.")


def load(training):
    set_seed(SEED)
    tokenizer = AutoTokenizer.from_pretrained(BASE, local_files_only=True)
    tokenizer.padding_side = "right"
    model = AutoModelForSequenceClassification.from_pretrained(
        BASE, num_labels=len(AREAS), dtype=DTYPE, local_files_only=True,
        pad_token_id=tokenizer.pad_token_id, use_cache=False,
    )
    if training:
        config = LoraConfig(task_type="SEQ_CLS", r=8, lora_alpha=16, lora_dropout=0.05,
                            target_modules=["q_proj", "v_proj"], modules_to_save=["score"])
        model = get_peft_model(model, config)
        for param in model.parameters():
            if param.requires_grad:
                param.data = param.data.float()
    else:
        meta = json.loads((ADAPTER / "areas.json").read_text(encoding="utf-8"))
        if meta != {"areas": list(AREAS), "revision": REVISION}:
            raise ValueError("Adaptador incompatível.")
        model = PeftModel.from_pretrained(model, str(ADAPTER), local_files_only=True)
    return model.to(DEVICE), tokenizer


def encode(tokenizer, texts):
    # A última posição válida, igual em todas as frases, concentra a classificação.
    tokens = tokenizer(texts, truncation=True, max_length=MAX_LEN - 1,
                       add_special_tokens=False, return_attention_mask=False)["input_ids"]
    ids = [row + [tokenizer.eos_token_id] for row in tokens]
    return tokenizer.pad({"input_ids": ids}, padding=True, return_tensors="pt").to(DEVICE)


def logits(model, tokenizer, texts):
    with torch.autocast(device_type=DEVICE, dtype=DTYPE, enabled=DEVICE == "cuda"):
        return model(**encode(tokenizer, texts)).logits.float()


@torch.inference_mode()
def readiness(model, tokenizer):
    model.eval()
    passed = 0
    for i, (text, target) in enumerate(PROBES + CHECKS):
        confidence, pred = logits(model, tokenizer, [text]).softmax(1).max(1)
        if AREAS[pred.item()] == target and (i >= len(PROBES) or confidence.item() >= 0.72):
            passed += 1
    return passed, len(PROBES) + len(CHECKS)


def train(model, tokenizer):
    if ADAPTER.exists():
        raise FileExistsError("Guarde o adaptador anterior antes de treinar.")
    data = training_data()
    params = [p for p in model.parameters() if p.requires_grad]
    log(f"{sum(p.numel() for p in params)} parâmetros treináveis em {DEVICE}")
    model.train()
    optim = torch.optim.AdamW(params, lr=PEAK_LR, weight_decay=0.01)
    rng = random.Random(SEED)
    total_steps = EPOCHS * math.ceil(len(data) / BATCH)
    step = 0
    started = time.monotonic()
    history = []
    validations = []
    best = None
    selected_epoch = 0
    for epoch in range(EPOCHS):
        rng.shuffle(data)
        losses = []
        for start in range(0, len(data), BATCH):
            step += 1
            texts, targets = zip(*data[start:start+BATCH])
            optim.param_groups[0]["lr"] = PEAK_LR * min(step / 10, 1.0, (total_steps-step+1)/45)
            optim.zero_grad(set_to_none=True)
            scores = logits(model, tokenizer, list(texts))
            loss = torch.nn.functional.cross_entropy(
                scores, torch.tensor(targets, device=DEVICE)
            )
            loss.backward()
            torch.nn.utils.clip_grad_norm_(params, 1.0, error_if_nonfinite=True)
            optim.step()
            losses.append(loss.item() * len(texts))
            if step % 10 == 1:
                log(f"Passo {step}/{total_steps} | perda {loss.item():.4f}")
        history.append(round(sum(losses) / len(data), 5))
        log(f"Época {epoch+1} | perda média {history[-1]}")
        report = measure(model, tokenizer, "validation")
        logistics = report["by_area"]["tms"]["correct"]
        worst = min(r["correct"] for r in report["by_area"].values())
        score = (report["correct"], logistics, worst, -report["cross_entropy"])
        if REFERENCE:
            score = (report["correct"], -report["cross_entropy"])
        accepted, required = readiness(model, tokenizer)
        validations.append({"correct": report["correct"], "cross_entropy": report["cross_entropy"],
                            "logistics": logistics, "worst_area": worst,
                            "checks_passed": accepted, "checks_required": required})
        log(f"Verificações operacionais {accepted}/{required}")
        if accepted == required and (best is None or score > best):
            best = score
            selected_epoch = epoch + 1
            model.save_pretrained(ADAPTER, safe_serialization=True, save_embedding_layers=False)
        model.train()
    if best is None:
        raise RuntimeError("Nenhuma época atendeu às verificações operacionais.")
    # O identificador público evita expor o caminho local da estação.
    config_path = ADAPTER / "adapter_config.json"
    config = json.loads(config_path.read_text(encoding="utf-8"))
    config["base_model_name_or_path"] = "Qwen/Qwen2.5-0.5B-Instruct"
    write_json(config_path, config)
    (ADAPTER / "README.md").write_text(
        "# EDY Suite · classificação de intenção\n\n"
        "Adaptador LoRA para Qwen2.5-0.5B-Instruct. "
        "Carregue a base da revisão indicada em areas.json. "
        "Consulte docs/modelo.md no projeto para reprodução, métricas e limites.\n",
        encoding="utf-8",
    )
    write_json(ADAPTER / "areas.json", {"areas": AREAS, "revision": REVISION})
    sources = ["prompts", "variations", "operations"]
    if not REFERENCE:
        sources.append("contexts")
    write_json(OUTPUT / "training.json", {
        "seed": SEED, "learning_rate": PEAK_LR, "sources": sources,
        "revision": REVISION, "labels": AREAS,
        "training_rows": len(data), "unique_prompts": sum(
            len(load_dataset(part)) for part in sources
        ),
        "validation_by_epoch": validations,
        "selected_epoch": selected_epoch,
        "loss_by_epoch": history, "steps": total_steps,
        "trainable_params": sum(p.numel() for p in params),
        "device": torch.cuda.get_device_name() if DEVICE == "cuda" else DEVICE,
        "seconds": round(time.monotonic() - started, 2),
    })


def write_json(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


@torch.inference_mode()
def measure(model, tokenizer, dataset):
    model.eval()
    holdout = load_dataset(dataset)
    total_loss = 0.0
    correct = 0
    errors = []
    by_area = {name: {"n": 0, "correct": 0} for name in AREAS}
    for start in range(0, len(holdout), BATCH):
        batch = holdout[start:start+BATCH]
        scores = logits(model, tokenizer, [s for s, _ in batch])
        labels = torch.tensor([i for _, i in batch], device=DEVICE)
        total_loss += torch.nn.functional.cross_entropy(scores, labels, reduction="sum").item()
        for (s, expected), pred in zip(batch, scores.argmax(1).tolist()):
            area = AREAS[expected]
            by_area[area]["n"] += 1
            if pred == expected:
                correct += 1
                by_area[area]["correct"] += 1
            else:
                errors.append({"text": s, "area": area, "prediction": AREAS[pred]})
    result = {"n": len(holdout), "correct": correct, "accuracy": correct / len(holdout),
              "by_area": by_area, "errors": errors,
              "cross_entropy": round(total_loss / len(holdout), 6)}
    log(f"{dataset} | Acertos {correct}/{len(holdout)}")
    return result


@torch.inference_mode()
def validate(model, tokenizer):
    write_json(OUTPUT / "validation-result.json", measure(model, tokenizer, "validation"))


@torch.inference_mode()
def evaluate(model, tokenizer):
    validate(model, tokenizer)
    write_json(OUTPUT / "evaluation.json", measure(model, tokenizer, "holdout"))
    write_json(OUTPUT / "field-result.json", measure(model, tokenizer, "field-check"))
    write_json(OUTPUT / "pilot-result.json", measure(model, tokenizer, "pilot-check"))
    write_json(OUTPUT / "release-result.json", measure(model, tokenizer, "release-check"))


@torch.inference_mode()
def serve(model, tokenizer):
    model.eval()
    for line in sys.stdin:
        try:
            req = json.loads(line)
            if not isinstance(req, dict) or type(req.get("id")) is not int:
                raise ValueError("Identificador inválido")
            text = req.get("text")
            if not isinstance(text, str) or not text.strip() or len(text) > 4096:
                raise ValueError("Consulta inválida")
            scores = logits(model, tokenizer, [text.strip()])
            confidence, pred = scores.softmax(1).max(1)
            print(json.dumps({"id": req["id"], "area": AREAS[pred.item()],
                              "confidence": round(confidence.item(), 6)}, allow_nan=False), flush=True)
        except ValueError:
            log("Consulta descartada.")


if __name__ == "__main__":
    commands = {"train": train, "reference": train, "validate": validate, "evaluate": evaluate, "serve": serve}
    if len(sys.argv) not in (2, 3) or sys.argv[1] not in commands:
        sys.exit("Uso: model.py train | reference | validate | evaluate | serve [experimento]")
    if len(sys.argv) == 3:
        name = sys.argv[2]
        if not name.isascii() or not name.replace("-", "").isalnum():
            sys.exit("Nome de experimento inválido.")
        OUTPUT = CACHE / name
        ADAPTER = OUTPUT / "adapter"
    if sys.argv[1] != "serve":
        verify_split()
    REFERENCE = sys.argv[1] == "reference"
    commands[sys.argv[1]](*load(sys.argv[1] in ("train", "reference")))
