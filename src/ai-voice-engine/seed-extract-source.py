"""Extract the pinned engine source safely, including long Windows filenames."""
import os
import shutil
import sys
import zipfile
from pathlib import Path, PurePosixPath

root=Path(sys.argv[2]).resolve()
def native(path):
    value=str(path)
    return '\\\\?\\'+value if os.name=='nt' and not value.startswith('\\\\?\\') else value
os.makedirs(native(root),exist_ok=True)
total=0
with zipfile.ZipFile(sys.argv[1]) as archive:
    for entry in archive.infolist():
        name=PurePosixPath(entry.filename)
        if name.is_absolute() or '..' in name.parts or '\\' in entry.filename or ':' in entry.filename:
            raise ValueError('Unsafe archive path')
        if ((entry.external_attr>>16)&0xF000)==0xA000: raise ValueError('Archive links are not allowed')
        total+=entry.file_size
        if total>512*1024**2: raise ValueError('Archive exceeds source size limit')
        target=root.joinpath(*name.parts).resolve()
        target.relative_to(root)
        if entry.is_dir(): os.makedirs(native(target),exist_ok=True)
        else:
            os.makedirs(native(target.parent),exist_ok=True)
            with archive.open(entry) as source,open(native(target),'wb') as destination:
                shutil.copyfileobj(source,destination)
print('SOURCE_EXTRACTED')
