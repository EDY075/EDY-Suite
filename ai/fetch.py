"""Copia o snapshot público fixado. Arquivos diferentes exigem revisão manual."""
from hashlib import file_digest
from pathlib import Path
from shutil import copyfileobj
from urllib.request import urlopen

BASE = Path(__file__).resolve().parents[1] / ".cache" / "qwen"
REVISION = "7ae557604adf67be50417f59c2c2f167def9a775"
URL = f"https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct/resolve/{REVISION}/"
FILES = {
    "config.json": "18E18AFCACCAFADE98DAF13A54092927904649E1DD4EBA8299AB717D5D94FF45",
    "generation_config.json": "E558847A8B4402616F1273797B015104DC266FE4B520056FCA88823BA8F8EBE6",
    "LICENSE": "832DD9E00A68DD83B3C3FB9F5588DAD7DCF337A0DB50F7D9483F310CD292E92E",
    "model.safetensors": "FDF756FA7FCBE7404D5C60E26BFF1A0C8B8AA1F72CED49E7DD0210FE288FB7FE",
    "tokenizer_config.json": "5B5D4F65D0ACD3B2D56A35B56D374A36CBC1C8FA5CF3B3FEBBBFABF22F359583",
    "tokenizer.json": "C0382117EA329CDF097041132F6D735924B697924D6F6FC3945713E96CE87539",
}


def verify(path, expected):
    with path.open("rb") as stream:
        if file_digest(stream, "sha256").hexdigest().upper() != expected:
            raise ValueError(f"SHA-256 divergente em {path}")


if __name__ == "__main__":
    BASE.mkdir(parents=True, exist_ok=True)
    for name, digest in FILES.items():
        path = BASE / name
        if not path.exists():
            temp = BASE / (name + ".partial")
            with urlopen(URL + name, timeout=120) as response, temp.open("wb") as out:
                copyfileobj(response, out, 1024 * 1024)
            verify(temp, digest)
            temp.replace(path)
        else:
            verify(path, digest)
        print(f"OK {name}")
