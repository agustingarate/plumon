#!/usr/bin/env python3
"""Register the shipped Native Messaging host for one unpacked extension."""

import argparse
import json
import re
import shlex
import sys
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("extension_id", help="ID de 32 letras de la extensión")
    parser.add_argument("--chrome-user-data-dir", type=Path, help="directorio de datos de Chrome, si usás un perfil de prueba")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-p]{32}", args.extension_id):
        parser.error("El ID debe tener 32 letras entre a y p.")
    if sys.platform == "darwin":
        default = Path.home() / "Library/Application Support/Google/Chrome"
    elif sys.platform.startswith("linux"):
        default = Path.home() / ".config/google-chrome"
    else:
        parser.error("El proceso local requiere macOS o Linux.")
    root = (args.chrome_user_data_dir or default).expanduser().resolve()
    manifest_dir = root / "NativeMessagingHosts"
    support = manifest_dir / "feedback-visual" / args.extension_id
    support.mkdir(mode=0o700, parents=True, exist_ok=True)
    name = "local.feedback_visual"
    origin = "chrome-extension://" + args.extension_id + "/"
    host = Path(__file__).resolve().with_name("host.py")
    launcher = support / "iniciar"
    launcher.write_text(
        "#!/bin/sh\n"
        + "export FEEDBACK_VISUAL_NATIVE_STATE=" + shlex.quote(str(support / "carpetas")) + "\n"
        + "export FEEDBACK_VISUAL_NATIVE_ORIGIN=" + shlex.quote(origin) + "\n"
        + "exec " + shlex.quote(sys.executable) + " " + shlex.quote(str(host)) + ' "$@"\n',
        encoding="utf-8",
    )
    launcher.chmod(0o700)
    manifest = manifest_dir / (name + ".json")
    manifest.write_text(json.dumps({
        "name": name, "description": "Guardado local de Feedback visual",
        "path": str(launcher), "type": "stdio", "allowed_origins": [origin],
    }, indent=2) + "\n", encoding="utf-8")
    print("Proceso local registrado en " + str(manifest))


if __name__ == "__main__":
    main()
