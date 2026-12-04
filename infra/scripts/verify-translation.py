#!/usr/bin/env python3
"""Run inside the cluster before selecting local MT. No provider credentials."""
import json
import re
import time
import urllib.request

ORIGIN = "http://claritas-translation:5000"

def call(path, body=None):
    request = urllib.request.Request(ORIGIN + path, data=None if body is None else json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(request, timeout=90) as response:
        return json.load(response)

assert call("/health")["status"] == "ok"
languages = call("/languages")
supported = {item["code"]: item["targets"] for item in languages}
samples = {
    "fr": "Le port est fermé après un séisme de magnitude 6.",
    "es": "El puerto está cerrado después de un terremoto de magnitud 6.",
    "ar": "أُغلق الميناء بعد زلزال بقوة 6 درجات.",
    "ru": "Порт закрыт после землетрясения магнитудой 6.",
    "zh-Hans": "港口在6级地震后关闭。",
    "de": "Der Hafen ist nach einem Erdbeben der Stärke 6 geschlossen.",
}
for source, text in samples.items():
    assert "en" in supported.get(source, []), f"Missing {source}->en model"
    started = time.monotonic()
    result = call("/translate", {"q": [text], "source": source, "target": "en", "format": "text", "glossary": {"6": "6"}})
    output = result["translatedText"]
    assert isinstance(output, list) and len(output) == 1 and output[0].strip(), "Empty translation"
    print(json.dumps({"source": source, "target": "en", "seconds": round(time.monotonic() - started, 2), "translation": output[0]}), flush=True)
    assert output[0] != text and "6" in output[0], "Untranslated text or numeric evidence lost"
    assert re.search(r"[A-Za-z]{3}", output[0]), "Wrong target script"
print(json.dumps({"supported_languages": len(languages), "checks": "passed"}), flush=True)
