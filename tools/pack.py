"""Build the Electron application archive locally, without a network or publishing step."""
import hashlib
import json
from pathlib import Path
import struct
import sys

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'build' / 'app.asar'


def regular(file):
    if file.is_symlink() or file.is_junction() or not file.resolve().is_relative_to(ROOT):
        raise ValueError(f'Unexpected link: {file}')
    return file


def inputs():
    for name in ('app.js', 'index.html', 'main.js', 'package.json', 'preload.js',
                 'startup.html', 'styles.css', 'LICENSE', 'UNRAR-EXCEPTION.md'):
        yield regular(ROOT / name)
    package = json.loads((ROOT / 'package.json').read_bytes())
    for name, version in package['dependencies'].items():
        folder = regular(ROOT / 'node_modules' / name)
        meta = json.loads(regular(folder / 'package.json').read_bytes())
        if meta['name'] != name or meta['version'] != version:
            raise ValueError('Run npm ci first')
        for file in sorted(folder.rglob('*')):
            if regular(file).is_file() and (file.suffix in ('.js', '.json', '.wasm') or file.name.startswith('LICENSE')):
                yield file
    for folder in ('src', 'assets'):
        for file in sorted(regular(ROOT / folder).rglob('*')):
            if regular(file).is_file() and file.suffix in ('.js', '.json', '.svg', '.png', '.css', '.txt'):
                yield file


def encode():
    header = {'files': {}}
    content = bytearray()
    for file in inputs():
        data = file.read_bytes()
        node = header
        for part in file.relative_to(ROOT).parts[:-1]:
            node = node['files'].setdefault(part, {'files': {}})
        block = 4 * 1024 * 1024
        node['files'][file.name] = {
            'size': len(data), 'offset': str(len(content)),
            'integrity': {'algorithm': 'SHA256', 'hash': hashlib.sha256(data).hexdigest(),
                          'blockSize': block, 'blocks': [hashlib.sha256(data[i:i+block]).hexdigest()
                                                         for i in range(0, len(data), block)]}}
        content.extend(data)
    raw = json.dumps(header, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    padded = raw + b'\0' * (-len(raw) % 4)
    return struct.pack('<IIII', 4, len(padded)+8, len(padded)+4, len(raw)) + padded + content


def verify(packed):
    start = 8 + struct.unpack_from('<I', packed, 4)[0]
    tree = json.loads(packed[16:16+struct.unpack_from('<I', packed, 12)[0]])
    count = 0
    for file in inputs():
        node = tree
        for part in file.relative_to(ROOT).parts:
            node = node['files'][part]
        at = start + int(node['offset'])
        if packed[at:at+node['size']] != file.read_bytes():
            raise ValueError(f'Archive verification failed: {file.name}')
        count += 1
    print('Verified', count, 'files, SHA-256', hashlib.sha256(packed).hexdigest())


if __name__ == '__main__':
    data = encode()
    verify(data)
    if '--check' not in sys.argv:
        regular(OUT.parent).mkdir(exist_ok=True)
        if not regular(OUT).exists():
            with OUT.open('xb') as handle:
                handle.write(data)
        if OUT.read_bytes() != data:
            raise ValueError('Existing build/app.asar differs. Move the old build before rebuilding.')
