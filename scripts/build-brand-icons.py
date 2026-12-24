"""Resize the supplied PNG only; never redraw/vectorize or modify its source.
Run with Pillow installed: python scripts/build-brand-icons.py
"""
from pathlib import Path
import hashlib,json,math
from PIL import Image
ROOT=Path(__file__).resolve().parents[1]
source=ROOT/'site/assets/brand/dayweave-source.png';out=ROOT/'site/assets/icons';out.mkdir(exist_ok=True)
original=Image.open(source);rgb=original.convert('RGBA');side=max(rgb.size)
background=rgb.getpixel((0,0))[:3];square=Image.new('RGB',(side,side),background)
square.paste(rgb,((side-rgb.width)//2,(side-rgb.height)//2),rgb)
for size in [192,512]:square.resize((size,size),Image.Resampling.LANCZOS).save(out/f'icon-{size}.png')
for size in [192,512]:
 canvas=Image.new('RGB',(size,size),background);inner=round(size*.84)
 canvas.paste(square.resize((inner,inner),Image.Resampling.LANCZOS),((size-inner)//2,(size-inner)//2));canvas.save(out/f'icon-maskable-{size}.png')
 # Check every visible white/mint symbol pixel remains inside the 40% radius.
 for y in range(size):
  for x in range(size):
   r,g,b=canvas.getpixel((x,y))
   if g>120 and (r>180 or g>r*1.2):assert math.hypot(x-(size-1)/2,y-(size-1)/2)<=size*.4,'Unsafe maskable symbol'
square.resize((180,180),Image.Resampling.LANCZOS).save(out/'apple-touch-icon.png')
square.resize((32,32),Image.Resampling.LANCZOS).save(out/'favicon.png')
print(json.dumps({'source_size':original.size,'source_mode':original.mode,'source_sha256':hashlib.sha256(source.read_bytes()).hexdigest(),'maskable_safe_area':'passed'},ensure_ascii=False))
# Brand-specific URLs make platforms fetch the supplied image again. Keep the
# original URLs for already installed service workers and notification payloads.
for name in ['icon-192.png','icon-512.png','icon-maskable-192.png','icon-maskable-512.png','apple-touch-icon.png','favicon.png']:
 (out/('dayweave-'+name)).write_bytes((out/name).read_bytes())
