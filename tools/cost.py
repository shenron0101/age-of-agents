#!/usr/bin/env python3
"""What a running Herdr window costs: tools/cost.py [pid] [samples] [seconds]. Linux only.

"main" is the thread that lays the window out and runs the mods; "all" is the whole process.
"wakes" counts how often the main thread woke, a fair guide to how many frames were asked for."""
import os, subprocess, sys, time

pid = int(sys.argv[1]) if len(sys.argv) > 1 else int(subprocess.check_output(["pgrep", "-x", "herdr-app"]).split()[0])
samples = int(sys.argv[2]) if len(sys.argv) > 2 else 3
span = float(sys.argv[3]) if len(sys.argv) > 3 else 10
HZ = os.sysconf("SC_CLK_TCK")

def cpu(path):
    with open(path) as f:
        fields = f.read().rsplit(")", 1)[1].split()
    return (int(fields[11]) + int(fields[12])) / HZ

def wakes():
    with open(f"/proc/{pid}/task/{pid}/status") as f:
        return next(int(line.split()[1]) for line in f if line.startswith("voluntary"))

def read():
    return cpu(f"/proc/{pid}/task/{pid}/stat"), cpu(f"/proc/{pid}/stat"), wakes(), time.monotonic()

got = []
for _ in range(samples):
    a = read(); time.sleep(span); b = read(); d = b[3] - a[3]
    got.append(((b[0] - a[0]) / d * 100, (b[1] - a[1]) / d * 100, (b[2] - a[2]) / d))
main, everything, woke = (sorted(column) for column in zip(*got))
middle = len(got) // 2
print(f"main {main[middle]:5.1f}% (of one core, {main[0]:.0f}-{main[-1]:.0f})  all {everything[middle]:6.1f}%  wakes {woke[middle]:4.0f}/s")
