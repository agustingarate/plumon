#!/usr/bin/env python3
"""Native Messaging host for Feedback visual on macOS and Linux."""

import base64
import binascii
import errno
import json
import os
import re
import secrets
import stat
import struct
import subprocess
import sys
from contextlib import contextmanager
from pathlib import Path
from agents import recent_projects

UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
SESSION = re.compile(r"sesion-\d{4}-\d{2}-\d{2}-\d{6}--[0-9a-f]{12}", re.ASCII)
NAMED_REPORT = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*--[0-9a-f]{12}")
TOKEN = re.compile(r"[0-9a-f]{32}")
STATE = Path(os.environ["FEEDBACK_VISUAL_NATIVE_STATE"])
ORIGIN = os.environ["FEEDBACK_VISUAL_NATIVE_ORIGIN"]
DIRECTORY_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
FILE_PREFIX = {"captura.png": 24, "reporte.md": 256 * 1024, "pendiente.json": 640 * 1024, "reporte.json": 256 * 1024,
               "index.html": 1024}
MAX_MESSAGE = 64 * 1024 * 1024


def atomic_write(directory, name, data):
    temp = ".feedback-visual-" + secrets.token_hex(16)
    fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW,
                 0o600, dir_fd=directory)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp, name, src_dir_fd=directory, dst_dir_fd=directory)
    finally:
        try:
            os.unlink(temp, dir_fd=directory)
        except FileNotFoundError:
            pass


class FolderMismatchError(ValueError):
    pass


def register(value, proof=None):
    if not isinstance(value, str) or len(value) > 4096:
        raise ValueError("Indicá la ruta absoluta de una carpeta existente.")
    candidate = Path(value).expanduser()
    if not candidate.is_absolute():
        raise ValueError("Indicá la ruta absoluta de una carpeta existente.")
    folder = candidate.resolve(strict=True)
    if proof is None and (folder.parent == folder or folder == Path.home()):
        raise PermissionError("Elegí una carpeta dedicada a los reportes.")
    with opened_directory(folder) as fd:
        folder_stat = os.fstat(fd)
        if proof is not None:
            try:
                marker = os.stat(".feedback-visual-link-" + proof, dir_fd=fd, follow_symlinks=False)
                matches = stat.S_ISREG(marker.st_mode) and marker.st_size == 0
            except FileNotFoundError:
                matches = False
            if not matches:
                raise FolderMismatchError("Esa ruta no corresponde a la carpeta elegida en Chrome.")
    token = secrets.token_hex(16)
    info = {"path": str(folder), "device": folder_stat.st_dev, "inode": folder_stat.st_ino}
    if proof is not None:
        info["reveal_only"] = True
    STATE.mkdir(mode=0o700, parents=True, exist_ok=True)
    with opened_directory(STATE) as fd:
        atomic_write(fd, token + ".json", json.dumps(info).encode())
    return {"kind": "native-reveal" if proof is not None else "native", "id": token, "name": folder.name}


@contextmanager
def opened_directory(path, parent=None):
    fd = os.open(path, DIRECTORY_FLAGS, dir_fd=parent)
    try:
        yield fd
    finally:
        os.close(fd)


@contextmanager
def open_destination(token):
    if not isinstance(token, str) or not TOKEN.fullmatch(token):
        raise ValueError("Identificador de carpeta inválido.")
    with (STATE / (token + ".json")).open(encoding="utf-8") as handle:
        info = json.load(handle)
    with opened_directory(info["path"]) as fd:
        current = os.fstat(fd)
        if (current.st_dev, current.st_ino) != (info["device"], info["inode"]):
            raise FileNotFoundError("La carpeta cambió de ubicación o fue reemplazada.")
        yield fd, info


def is_report(name):
    return bool(UUID.fullmatch(name) or (len(name) <= 40 and NAMED_REPORT.fullmatch(name)))


def directory_kind(path):
    if not isinstance(path, list) or len(path) > 2 or not all(isinstance(part, str) for part in path):
        raise ValueError("Ruta de reporte inválida.")
    if not path:
        return "root"
    if len(path) == 1 and UUID.fullmatch(path[0]):
        return "report"
    if SESSION.fullmatch(path[0]):
        if len(path) == 1:
            return "session"
        if is_report(path[1]):
            return "report"
    raise ValueError("Ruta de reporte inválida.")


@contextmanager
def walk_path(root, path, create=False):
    if not path:
        yield root
        return
    with walk_path(root, path[:-1]) as parent:
        if create:
            try:
                os.mkdir(path[-1], mode=0o700, dir_fd=parent)
            except FileExistsError:
                pass
        with opened_directory(path[-1], parent) as folder:
            yield folder


def file_access(directory, op, file, data, offset=0):
    if op == "write":
        try:
            existing = os.stat(file, dir_fd=directory, follow_symlinks=False)
            if not stat.S_ISREG(existing.st_mode):
                raise PermissionError("El archivo de destino no es un archivo regular.")
        except FileNotFoundError:
            pass
        atomic_write(directory, file, base64.b64decode(data, validate=True))
        return None
    fd = os.open(file, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
    try:
        details = os.fstat(fd)
        if not stat.S_ISREG(details.st_mode):
            raise IsADirectoryError("El archivo de destino no es un archivo regular.")
        if op == "image-chunk":
            if file != "captura.png" or type(offset) is not int or not 0 <= offset < details.st_size:
                raise ValueError("Posición de lectura inválida.")
            os.lseek(fd, offset, os.SEEK_SET)
            prefix = os.read(fd, 384 * 1024)
        else:
            prefix = os.read(fd, FILE_PREFIX[file])
    finally:
        os.close(fd)
    return {"size": details.st_size, "data": base64.b64encode(prefix).decode()}


def reveal_folder(path):
    command = "/usr/bin/open" if sys.platform == "darwin" else "xdg-open"
    try:
        subprocess.run([command, path], check=True, timeout=8, stdin=subprocess.DEVNULL,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except (OSError, subprocess.SubprocessError) as error:
        raise ValueError("El sistema no pudo abrir la carpeta en el gestor de archivos.") from error


def execute(message):
    op = message.get("op")
    if op == "agent-projects":
        return recent_projects(message.get("agent"))
    if op == "register":
        return register(message.get("path"))
    if op == "register-reveal":
        proof = message.get("proof")
        if not isinstance(proof, str) or not UUID.fullmatch(proof):
            raise ValueError("No se recibió una verificación válida de Chrome.")
        return register(message.get("path"), proof)

    with open_destination(message.get("destination")) as (root, info):
        if op == "destination-path":
            return info["path"]
        if op == "reveal":
            return reveal_folder(info["path"])
        if info.get("reveal_only"):
            raise PermissionError("Esta carpeta está vinculada solo para abrirla.")
        if op == "access":
            return None
        path = message.get("path", [])
        kind = directory_kind(path)
        if op == "list":
            after = message.get("after", "")
            if kind == "report":
                return []
            if kind == "session":
                accepted = is_report
            else:
                def accepted(name):
                    return UUID.fullmatch(name) or SESSION.fullmatch(name)
            with walk_path(root, path) as folder:
                with os.scandir(folder) as entries:
                    return sorted(entry.name for entry in entries if entry.name > after
                                  and accepted(entry.name) and entry.is_dir(follow_symlinks=False))[:300]
        if op == "directory":
            with walk_path(root, path, message.get("create") is True):
                return None
        if op not in ("read", "write", "image-chunk"):
            raise ValueError("Operación desconocida.")
        file = message.get("file")
        if kind in ("root", "session"):
            permitted = ("index.html",)
        elif kind == "report":
            permitted = ("captura.png", "reporte.md", "reporte.json", "pendiente.json")
        else:
            permitted = ()
        if op == "write" and kind == "root" and isinstance(file, str) and file.startswith("seleccion-") and file.endswith(".md") and UUID.fullmatch(file[10:-3]):
            permitted = (file,)
        if file not in permitted:
            raise ValueError("Nombre de archivo inválido.")
        with walk_path(root, path) as folder:
            return file_access(folder, op, file, message.get("data"), message.get("offset", 0))


def error_name(error):
    if isinstance(error, FolderMismatchError):
        return "FolderMismatchError"
    if isinstance(error, FileNotFoundError):
        return "NotFoundError"
    if isinstance(error, (NotADirectoryError, IsADirectoryError)) or getattr(error, "errno", None) == errno.ELOOP:
        return "TypeMismatchError"
    if isinstance(error, PermissionError):
        return "NotAllowedError"
    if isinstance(error, OSError) and error.errno == errno.ENOSPC:
        return "QuotaExceededError"
    return "NativeHostError"


def serve():
    if len(sys.argv) != 2 or sys.argv[1].rstrip("/") != ORIGIN.rstrip("/"):
        return
    source, output = sys.stdin.buffer, sys.stdout.buffer
    while header := source.read(4):
        if len(header) != 4:
            break
        (length,) = struct.unpack("=I", header)
        if not 0 < length <= MAX_MESSAGE:
            break
        data = source.read(length)
        if len(data) != length:
            break
        message = {}
        try:
            message = json.loads(data)
            if not isinstance(message, dict):
                return
            reply = {"id": message.get("id"), "ok": True, "value": execute(message)}
        except (OSError, ValueError, TypeError, binascii.Error, subprocess.SubprocessError) as error:
            reply = {"id": message.get("id"), "ok": False, "name": error_name(error),
                     "error": error.strerror if isinstance(error, OSError) and error.strerror else ("El sistema no pudo abrir el agente. Verificá que esté instalado." if isinstance(error, subprocess.SubprocessError) else str(error))}
        payload = json.dumps(reply, ensure_ascii=False).encode()
        output.write(struct.pack("=I", len(payload)) + payload)
        output.flush()


if __name__ == "__main__":
    serve()
