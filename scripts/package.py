"""Build a deterministic local distribution, including untracked runtime files."""
from pathlib import Path
import hashlib
import json
import re
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def package(output=None):
    extension = ROOT / 'extension'
    for source in extension.glob('*.js'):
        text = source.read_text()
        for reference in re.findall(r'''(?:from\s*|import\s*\(\s*)['"](\.[^'"]+)['"]''', text):
            if not (source.parent / reference).is_file():
                raise ValueError(f'Dependencia ausente: {source.name} → {reference}')
    for source in extension.glob('*.html'):
        for reference in re.findall(r'''(?:src|href)=["']([^"']+)["']''', source.read_text()):
            if ':' not in reference and not reference.startswith('#') and not (source.parent / reference.split('?')[0]).is_file():
                raise ValueError(f'Recurso ausente: {source.name} → {reference}')
    version = json.loads((extension / 'manifest.json').read_text())['version']
    output = output or ROOT / 'dist' / f'plumon-{version}.zip'
    output.parent.mkdir(parents=True, exist_ok=True)
    files = [ROOT / 'README.md', *sorted((ROOT / 'docs' / 'imagenes').glob('*.png'))]
    files += [p for directory in ('extension', 'native') for p in (ROOT / directory).rglob('*')
              if p.is_file() and '__pycache__' not in p.parts and p.name != '.DS_Store']
    with zipfile.ZipFile(output, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for path in sorted(files):
            if path.is_symlink():
                raise ValueError(f'Enlace simbólico inesperado: {path}')
            info = zipfile.ZipInfo(path.relative_to(ROOT).as_posix(), date_time=(1980, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o100644 << 16
            archive.writestr(info, path.read_bytes())
    print(f'{output}\nSHA-256 {hashlib.sha256(output.read_bytes()).hexdigest()}')
    return output


if __name__ == '__main__':
    package()
