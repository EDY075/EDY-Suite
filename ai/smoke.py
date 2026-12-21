"""Verificação local do processo com entradas sintéticas."""
from pathlib import Path
import json
import subprocess
import sys

CHECKS = [
    ("Quais pedidos estão em separação?", "wms"),
    ("Como está minha entrega?", "tms"),
    ("Quero consultar notas fiscais", "fiscal"),
    ("Tenho chamados em aberto?", "helpdesk"),
    ("Onde fica o Workflow?", "flow"),
    ("Mostre o estoque de bobinas por favor", "wms"),
]


if __name__ == "__main__":
    requests = ["{}", "x", '{"id":2,"text":""}']
    requests.extend(json.dumps({"id": i, "text": text}, ensure_ascii=False)
                    for i, (text, _) in enumerate(CHECKS))
    result = subprocess.run(
        [sys.executable, str(Path(__file__).with_name("model.py")), "serve", *sys.argv[1:]],
        encoding="utf-8", input="\n".join(requests) + "\n",
        stdout=subprocess.PIPE, timeout=180, check=True,
    )
    rows = [json.loads(line) for line in result.stdout.splitlines()]
    if len(rows) != len(CHECKS):
        raise ValueError("Quantidade de respostas inesperada.")
    for i, (row, (_, target)) in enumerate(zip(rows, CHECKS)):
        if row["id"] != i or row["area"] != target or not 0 <= row["confidence"] <= 1:
            raise ValueError(f"Resposta inesperada no caso {i}")
    print(f"{len(rows)} classificações válidas, 3 entradas inválidas descartadas.")
