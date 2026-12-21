"""Referências executáveis para o contrato de conferência EDY. Sem rede."""

import argparse
import json
import re
from pathlib import Path

LIMITS = {"qtd": 6, "unitario": 6, "total": 12}
CASES = Path(__file__).resolve().parents[1] / "cases.json"


def legacy(query):
    """Reproduz a validação de caracteres seguida da conversão numérica."""
    for name, limit in LIMITS.items():
        field = query.get(name)
        if not isinstance(field, str) or not 1 <= len(field) <= limit:
            return {"status": "invalid"}
        if field.startswith("0") or any(c not in "0123456789" for c in field):
            return {"status": "invalid"}
    expected = int(query["qtd"]) * int(query["unitario"])
    status = "ok" if int(query["total"]) == expected else "mismatch"
    return {"status": status, "expected": expected}


def parse_number(value, width):
    if not isinstance(value, str) or not re.fullmatch(r"[1-9][0-9]*", value):
        return 0
    if len(value) > width:
        return 0
    number = 0
    for digit in value:
        number = number * 10 + ord(digit) - 48
    return number


def migrated(query):
    """Reproduz a conversão decimal por posição do exemplo TL++."""
    units, price, amount = (
        parse_number(query.get(key), width) for key, width in LIMITS.items()
    )
    if not units or not price or not amount:
        return {"status": "invalid"}
    expected = units * price
    status = "mismatch" if expected != amount else "ok"
    return {"status": status, "expected": expected}


def compare(cases, captures=None):
    report = {}
    for case in cases:
        label, inputs = case["case"], case["query"]
        if label in report:
            raise ValueError(f"Caso repetido: {label}")
        report[label] = legacy(inputs)
        if report[label] != case["result"] or migrated(inputs) != case["result"]:
            raise ValueError(f"Referências divergentes: {label}")
    if captures is not None:
        if set(captures) != {"advpl", "tlpp"}:
            raise ValueError("Informe os dois conjuntos de respostas.")
        for language, rows in captures.items():
            if not isinstance(rows, dict) or rows.keys() != report.keys():
                raise ValueError(f"Cobertura diferente: {language}")
            for key, expected in report.items():
                got = rows[key]
                if got != expected or (
                    "expected" in expected and type(got["expected"]) is not int
                ):
                    raise ValueError(f"Resposta divergente: {language} / {key}")
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--captures", type=Path)
    args = parser.parse_args()
    cases = json.loads(CASES.read_text(encoding="utf8"))
    captures = None
    if args.captures:
        captures = json.loads(args.captures.read_text(encoding="utf8"))
        if not isinstance(captures, dict):
            parser.error("As respostas devem estar agrupadas por linguagem.")
    report = compare(cases, captures)
    print(json.dumps(report, indent=2))
    scope = "Capturas comparadas" if args.captures else "Simulação local em Python"
    print(f"{scope} · {len(report)} casos · sem execução de AppServer")


if __name__ == "__main__":
    main()
