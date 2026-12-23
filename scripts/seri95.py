"""SERI95 학습·검증용 HGU1 파일을 읽어 라벨과 원본 픽셀을 Node에 전달한다."""
import hashlib
import sys
import zipfile
from pathlib import Path

source = Path(sys.argv[1])
test_digest = '50173129430793299c18ab31af0eb7389dc862edac089201ad17b49abe84a8e5'
training = '--train' in sys.argv[2:]
pe92 = '--pe92' in sys.argv[2:]
if pe92:
    expected = ('01a74d47cafa06017a19374856d242aba24601c6ab45dc4b452d43e2c5441ab1' if training
                else 'f1e1e3c27360358c4e941e741a25c8aa04f528cd9a24283fba9cd2b5ec062a92')
    if hashlib.sha256(source.read_bytes()).hexdigest() != expected:
        sys.exit('HangulDB의 PE92 원본을 확인하세요.')
elif not training and hashlib.sha256(source.read_bytes()).hexdigest() != test_digest:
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
        samples = []
        while offset < len(data):
            code = data[offset:offset + 2]
            if code.hex() != name[-9:-5].lower():
                sys.exit('글자 코드 오류')
            width, height = data[offset + 2:offset + 4]
            end = offset + 6 + width * height
            if end > len(data) or not width * height:
                sys.exit('그림 크기 오류')
            label = code.decode('euc_kr').encode('utf-16-le')
            samples.append(label + bytes([width, height]) + data[offset + 6:end])
            offset = end
        # PE92는 파일 끝에 라벨 오류가 집중된다는 배포자의 설명에 따라 학습에서만 제외한다.
        sys.stdout.buffer.writelines(samples[:-3] if pe92 and training else samples)
if training and not pe92 and digest.hexdigest() != '328d93ddfc7d972e491128eedc4123ee71beee29f976649f0ac0297349c0d0e6':
    sys.exit('SERI95 학습 파일을 확인하세요.')
