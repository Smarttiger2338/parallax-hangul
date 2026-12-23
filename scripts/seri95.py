"""SERI95 학습·검증용 HGU1 파일을 읽어 라벨과 원본 픽셀을 Node에 전달한다."""
import hashlib
import sys
import zipfile
from pathlib import Path

source = Path(sys.argv[1])
test_digest = '50173129430793299c18ab31af0eb7389dc862edac089201ad17b49abe84a8e5'
training = sys.argv[2:] == ['--train']
if not training and hashlib.sha256(source.read_bytes()).hexdigest() != test_digest:
    sys.exit('HangulDB의 SERI_Test.zip 원본을 확인하세요.')

digest = hashlib.sha256()
with zipfile.ZipFile(source) as archive:
    for name in sorted(archive.namelist()):
        if not name.endswith('.hgu1'):
            continue
        data = archive.read(name)
        digest.update(data)
        if data[:8] != b'HGU1    ':
            sys.exit('HGU1 헤더 오류')
        offset = 8
        while offset < len(data):
            code = data[offset:offset + 2]
            if code.hex() != name[-9:-5].lower():
                sys.exit('글자 코드 오류')
            width, height = data[offset + 2:offset + 4]
            end = offset + 6 + width * height
            if end > len(data) or not width * height:
                sys.exit('그림 크기 오류')
            label = code.decode('euc_kr').encode('utf-16-le')
            sys.stdout.buffer.write(label + bytes([width, height]) + data[offset + 6:end])
            offset = end
if training and digest.hexdigest() != '328d93ddfc7d972e491128eedc4123ee71beee29f976649f0ac0297349c0d0e6':
    sys.exit('SERI95 학습 파일을 확인하세요.')
