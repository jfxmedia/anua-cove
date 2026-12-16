"""Compile the actual Custom node bodies with DXC, outside the UE material translator."""

from pathlib import Path
import subprocess
import sys
import tempfile

SHADERS = Path(__file__).resolve().parents[1] / "Shaders"


def compile_shaders(dxc):
    shore = (SHADERS / "Shore.hlsl").read_text()
    # Match the generated Custom expressions and the stage where each is evaluated.
    with tempfile.TemporaryDirectory() as tmp:
        for name, inputs, outputs in (
            ("Displace", "", ""),
            (
                "Water",
                "",
                "float3 NormalWS, float Rough, float Cover, float3 Scatter, float3 Absorb, float3 Behind",
            ),
            ("Sand", "float3 SandRGB", "float Rough"),
            ("Leaf", "float2 St", ""),
            ("Wind", "float2 St", ""),
        ):
            vertex = name in ("Displace", "Wind")
            source = (SHADERS / (name + ".hlsl")).read_text()
            if name in ("Displace", "Sand", "Water"):
                source = shore + source
            args = ["float3 Cm", "float Seconds"]
            if inputs:
                args.append(inputs)
            output_pins = outputs.split(", ") if outputs else []
            args.extend("inout " + pin for pin in output_pins)
            params = ["v.xyz", "v.w"]
            if inputs:
                params.append("v.xy" if inputs == "float2 St" else "v.xyz")
            params.extend(pin.split()[1] for pin in output_pins)
            entry = "SV_Position" if vertex else "SV_Target0"
            wrapper = "float3 Custom(" + ", ".join(args) + ") {\n" + source + "\n}\n"
            wrapper += "float4 main(float4 v:TEXCOORD0):" + entry + " {\n"
            wrapper += "".join(pin + "=0;\n" for pin in output_pins)
            wrapper += "float3 result = Custom(" + ", ".join(params) + ");\n"
            wrapper += "".join("result += " + pin.split()[1] + ";\n" for pin in output_pins)
            wrapper += "return float4(result, 1);\n}\n"
            path = Path(tmp) / (name + ".hlsl")
            path.write_text(wrapper)
            profile = "vs_6_6" if vertex else "ps_6_6"
            subprocess.run(
                [
                    dxc,
                    "-T",
                    profile,
                    "-HV",
                    "2021",
                    "-WX",
                    "-Fo",
                    str(path.with_suffix(".dxil")),
                    str(path),
                ],
                check=True,
            )
            print(f"{name} ({profile}) passed")


if __name__ == "__main__":
    compile_shaders(sys.argv[1] if len(sys.argv) > 1 else "dxc")
