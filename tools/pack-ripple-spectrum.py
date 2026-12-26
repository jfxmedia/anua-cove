#!/usr/bin/env python3
"""Offline, deterministic packing of original transport and periodic optical slopes.

RG: the original 512×512 capillary slopes, unchanged.
BA: a periodic world-gradient field with matched radial energy/covariance.
No runtime Python or additional GPU texture/sample is involved.
"""
from pathlib import Path
from importlib.metadata import version, PackageNotFoundError
import argparse
import hashlib
import tempfile
import stat

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--check-dependencies',action='store_true')
parser.add_argument('--input',default='public/assets/capillary.png')
parser.add_argument('--output',default='public/assets/capillary.png')
args=parser.parse_args()
# Explicit, pinned offline toolchain for deterministic 8-bit texture data.
# The normal build/runtime and unit checks need no Python installation.
expected={'numpy':'2.3.5','Pillow':'13.0.0'}
for package,pinned in expected.items():
    try: actual=version(package)
    except PackageNotFoundError: actual=None
    if actual!=pinned:
        raise SystemExit(f'Need {package}=={pinned} for ripple authoring. Install tools/ripple-spectrum-requirements.txt and set COVE_RIPPLE_PYTHON.')
if args.check_dependencies:
    raise SystemExit(0)
import numpy as np
from PIL import Image
with Image.open(args.input) as image:
    orig=np.array(image.convert('RGB'))
if orig.shape!=(512,512,3):
    raise ValueError('Expected the 512 × 512 original slope image')
n=orig.shape[0]
raw=orig[:,:,:2].astype(np.float64)/255-.5
# The original map's radial slope spectrum and covariance govern the new
# candidate. Spectrum allocation operates on the total of both channels;
# vector direction is the direction of the Fourier wave in world x/z.
orig_mean=raw.mean((0,1))
cov=np.cov(raw.reshape(-1,2).T,bias=True)
x=raw-orig_mean
freq=np.fft.fftfreq(n)*n
ky,kx=np.meshgrid(freq,freq,indexing='ij')
rad=np.hypot(kx,ky)
wx,wz=kx*.26,ky*.205
r=np.hypot(wx,wz)
theta=np.arctan2(wz,wx)
power=(abs(np.fft.fft2(x,axes=(0,1)))**2).sum(-1)
edges=[0.5,8,16,32,64,96,128,256,512]
rng=np.random.default_rng(119703)
# Generate smooth Hermitian phases from white noise. The derivative of
# a real periodic height field uses an imaginary odd multiplier.
phase=np.fft.fft2(rng.normal(size=(n,n)))
phase/=np.maximum(abs(phase),1e-15)
# Choose directional concentration to match variance ratio in world
# coordinates. This intentionally does NOT preserve the grid's fourfold
# angular spikes. Radial shells retain exact aggregate Fourier energy.
desired=(cov[0,0]-cov[1,1])/np.trace(cov)
ratio=cov[0,1]/np.trace(cov)*2
mask=(rad>=4)&(rad<110)
mask &= (abs(kx)<n/2)&(abs(ky)<n/2)
kappa=np.array([0.,0.])
for i in range(70):
    w=np.exp(kappa[0]*np.cos(2*theta)+kappa[1]*np.sin(2*theta))*mask
    # Infinite mode energy distribution is smoothed by using all
    # integer directions and squaring the deterministic phase once.
    q=np.zeros_like(w)
    for lo,hi in zip(edges[:-1],edges[1:]):
        m=(rad>=lo)&(rad<hi)
        q[m]=w[m]*power[m].sum()/max(1,w[m].sum())
    s=q.sum()
    current=np.array([(q*np.cos(2*theta)).sum()/s,(q*np.sin(2*theta)).sum()/s])
    kappa+=.7*(np.array([desired,ratio])-current)
q*=power.sum()/q.sum()
# World-gradient of a real height field (the height itself is not used).
# No affine whitening is needed: orientation distribution sets covariance.
amp=np.sqrt(q)/np.maximum(r,1e-12)
height=amp*phase
new=np.stack([np.fft.ifft2(1j*wx*height).real,np.fft.ifft2(1j*wz*height).real],-1)+orig_mean
# Quantize once, same format as the source slope channels. The independent
# legacy caustic.webp remains unchanged. Pack optical normals only in BA;
# retain original RG byte-for-byte for flow, foam and texture coordinates.
enc=np.clip(np.rint((new+.5)*255),0,255).astype(np.uint8)
assert np.all((new>-.5)&(new<.5)), 'Unexpected clipping'
packed=np.dstack([orig[...,:2],enc])
destination=Path(args.output)
mode=stat.S_IMODE(destination.stat().st_mode) if destination.exists() else 0o644
with tempfile.NamedTemporaryFile(dir=destination.parent,prefix='.ripple-',suffix='.png',delete=False) as output:
    name=Path(output.name)
try:
    Image.fromarray(packed,'RGBA').save(name,format='PNG')
    name.chmod(mode)
    name.replace(destination)
finally:
    if name.exists():
        name.unlink()
print('Packed periodic ripple RGBA; decoded SHA-256 '+hashlib.sha256(packed.tobytes()).hexdigest())
