"""Sample the scalar HLSL wave against the actual Python bed. Optional GNU C++20 check."""

from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "Content" / "Python"))
from anua_geometry import ground, strand  # noqa: E402

# Only the scalar shoreline functions are shared between HLSL and this CPU harness.
HEADER = """
#include <algorithm>
#include <cmath>
#include <iostream>
using namespace std;
struct float2 {float x, y;};
struct float3 {float x, y, z;};
float smoothstep(float a, float b, float x) {
    float t = clamp((x-a)/(b-a),0.f,1.f);
    return t*t*(3-2*t);
}
struct Shore {
"""
PROBE = """
};
int main() {
    Shore shore;
    float x, y, bed;
    while (cin >> x >> y >> bed) {
        for (int i=0; i<48; ++i) {
            float h = shore.swell({x,y},i*.1f).x;
            if (!isfinite(h) || abs(h) > .85f) return 1;
            cout << (h > bed ? '1' : '0');
        }
    }
}
"""


def check_runup():
    source = (ROOT / "Shaders/Shore.hlsl").read_text()
    strand_fn = source[source.index("float strand") : source.index("float hash")]
    swell_fn = source[source.index("float3 swell") : source.index("// Gap")]
    xs = [i * 0.4 for i in range(-50, 51)]
    ds = [i * 0.02 for i in range(-225, 401)]
    rows = []
    for x in xs:
        for d in ds:
            y = strand(x) + d
            rows.append(f"{x} {y} {ground(x, y)}\n")
    with tempfile.TemporaryDirectory() as folder:
        probe = Path(folder) / "probe.cpp"
        exe = Path(folder) / "probe.exe"
        probe.write_text(HEADER + strand_fn + swell_fn + PROBE)
        subprocess.run(
            ["g++", "-std=c++20", "-fsingle-precision-constant", "-O2", str(probe), "-o", str(exe)],
            check=True,
        )
        result = subprocess.check_output([str(exe)], input="".join(rows), text=True)
    if len(result) != len(rows) * 48:
        raise RuntimeError("Incomplete wave probe")
    largest = 0.0
    for i, x in enumerate(xs):
        offsets = []
        for t in range(48):
            wet = result[i * len(ds) * 48 + t : (i + 1) * len(ds) * 48 : 48]
            if wet[0] != "0" or wet[-1] != "1" or "10" in wet:
                raise ValueError(f"Disconnected or missing water at x={x:.2f}, t={t * 0.1:.1f}")
            offsets.append(ds[wet.index("1")])
        largest = max(largest, max(abs(a - b) for a, b in zip(offsets, offsets[1:])))
        if max(offsets) - min(offsets) < 1:
            raise ValueError(f"Too little retreat at x={x:.2f}")
    print(f"{len(xs) * 48} profiles connected. Largest 100 ms shoreline step {largest:.2f} m")
    if largest > 0.65:
        raise ValueError("Excessive shoreline jump")


if __name__ == "__main__":
    check_runup()
