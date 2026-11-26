"""Desktop integrations for the extension's native host (macOS and Linux)."""
import json
import os
import sys
try:
    import tomllib
except ImportError:  # The desktop metadata also works on Python before 3.11.
    tomllib = None
from pathlib import Path
from urllib.parse import unquote, urlsplit


def metadata(path):
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def recent_projects(agent):
    home = Path.home()
    roots = []
    if agent == "codex":
        codex = Path(os.environ.get("CODEX_HOME", home / ".codex"))
        state = metadata(codex / ".codex-global-state.json")
        if tomllib:
            try:
                with (codex / "config.toml").open("rb") as file:
                    roots.extend(tomllib.load(file).get("projects", {}))
            except (OSError, ValueError):
                pass
        roots.extend(state.get("electron-saved-workspace-roots", []))
        entries = state.get("local-projects", {})
        for project in (entries.values() if isinstance(entries, dict) else entries):
            if isinstance(project, dict):
                roots.extend(project.get("rootPaths", []))
    elif agent == "claude":
        roots.extend(metadata(home / ".claude.json").get("projects", {}))
    elif agent == "cursor":
        appdata = home / "Library/Application Support" if sys.platform == "darwin" else Path(os.environ.get("XDG_CONFIG_HOME", home / ".config"))
        for file in (appdata / "Cursor/User/workspaceStorage").glob("*/workspace.json"):
            uri = metadata(file).get("folder")
            if isinstance(uri, str):
                url = urlsplit(uri)
                if url.scheme == "file" and not url.netloc:
                    roots.append(unquote(url.path))
    else:
        raise ValueError("Agente desconocido.")
    return sorted({p for p in roots if isinstance(p, str) and Path(p).is_absolute() and Path(p).is_dir()})
