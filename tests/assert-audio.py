#!/usr/bin/env python3
"""Match the 329.63 Hz Harbor Signal fixture in an independently recorded PCM WAV."""
import argparse
import array
import json
import math
import os
import sys
import tempfile
import wave

FREQ = 329.63
INTERVAL = 0.25
REQUIRED_BLOCKS = 8

def evidence(path, start=0.0, end=None, frequency=FREQ):
    if start < 0 or end is not None and end <= start:
        raise ValueError("Expected 0 <= start < end")
    with wave.open(str(path), "rb") as w:
        rate, channels = w.getframerate(), w.getnchannels()
        if w.getsampwidth() != 2 or w.getcomptype() != "NONE" or rate < 4000 or channels < 1:
            raise ValueError("Expected signed 16-bit uncompressed PCM WAV (at least 4 kHz)")
        n = round(INTERVAL * rate)
        lo = min(w.getnframes(), round(start * rate))
        limit = min(w.getnframes(), round(end * rate)) if end is not None else w.getnframes()
        w.setpos(lo)
        # Coherent projection: broadband sound, a DC offset or the wrong note must not pass.
        omega = 2 * math.pi * frequency / rate
        co = [math.cos(i * omega) for i in range(n)]
        si = [math.sin(i * omega) for i in range(n)]
        runs = [0] * channels
        while w.tell() + n <= limit:
            raw = array.array("h"); raw.frombytes(w.readframes(n))
            if sys.byteorder != "little": raw.byteswap()
            if len(raw) != n * channels: break
            for ch in range(channels):
                samples = raw[ch::channels]
                power = sum(v*v for v in samples)
                if power > n * 32**2:
                    real = sum(v*c for v,c in zip(samples, co))
                    imag = sum(v*s for v,s in zip(samples, si))
                    purity = 2*(real*real + imag*imag)/(n*power)
                else:
                    purity = 0
                runs[ch] = runs[ch]+1 if purity >= 0.65 else 0
                if runs[ch] >= REQUIRED_BLOCKS:
                    return dict(matched=True, channel=ch+1, hz=frequency,
                                start_s=round((w.tell()-n*REQUIRED_BLOCKS)/rate, 3),
                                duration_s=round(n*REQUIRED_BLOCKS/rate,3))
        return dict(matched=False, hz=frequency, scanned_s=round(max(0,limit-lo)/rate,3))

def selftest():
    with tempfile.TemporaryDirectory() as folder:
        for name, frequency, duration, gain, expected in [
            ("positive", FREQ, 2.5, 1000, True), ("silence", FREQ, 3, 0, False),
            ("different_note", 440, 3, 1000, False), ("short_chime", FREQ, .5, 1000, False),
            ("barely_above_zero", FREQ, 3, 4, False)]:
            rate=8000; path=os.path.join(folder,name+".wav")
            with wave.open(path,"wb") as w:
                w.setparams((2,2,rate,0,"NONE","not compressed")); data=array.array("h")
                for i in range(int(rate*duration)):
                    data.extend((0, int(gain*math.sin(2*math.pi*frequency*i/rate))))
                if sys.byteorder != "little": data.byteswap()
                w.writeframes(data.tobytes())
            if evidence(path)["matched"] != expected: raise AssertionError(name)
            if expected and evidence(path, 0.5, 1.5)["matched"]: raise AssertionError("time limit")
        print("PASS fixture detector: stereo tone, silence, wrong note, short chime, low level, time bounds")

if __name__ == "__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("wav", nargs="?"); p.add_argument("--from", dest="start", type=float, default=0.0)
    p.add_argument("--to", type=float); p.add_argument("--self-test", action="store_true")
    p.add_argument("--control", action="store_true", help="Instead detect the independent 659.26 Hz desktop control, never the app fixture")
    a=p.parse_args()
    if a.self_test: selftest()
    else:
        if not a.wav: p.error("Supply the VM output WAV, or --self-test")
        result=evidence(a.wav,a.start,a.to, 659.26 if a.control else FREQ); print(json.dumps(result))
        sys.exit(0 if result["matched"] else 1)
