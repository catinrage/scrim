# Vehicle engine audio: research and implementation notes

Researched 2026-10-19. This note separates the inspected Scrim implementation, published results, and proposed tuning. Proposed numbers are sound-design starting points, not measurements of a particular vehicle.

## Findings in the previous Scrim implementation

`src/audio/vehicle-loops.ts` previously combined a sawtooth oscillator at the nominal firing frequency, a square oscillator one octave below it, a low-pass filter, and brown noise. The quad adds an octave-up square rasp. `revs()` selects a gear directly from speed thresholds and remaps speed to a normalized pitch, with a small throttle offset. There is no stored shift state or hysteresis. `src/audio/director.ts` already supplies speed, throttle, slip and engine state. The spatial chain, four-vehicle cap, quiet-loop cleanup, and horn/skid separation are useful existing boundaries to retain.

`VehicleEngineVoice` in `src/client/looks/vehicles/looks.ts` explicitly defines `idle` and `redline` as firing Hz. The following RPM values are **derived from those definitions**, not measured:

| Vehicle described by its look | Current firing Hz | Implied RPM using its stated cylinder count |
| --- | --- | --- |
| Four-cylinder pickup | 28–190 | 840–5,700 |
| V8 diesel Humvee | 22–140 | 330–2,100 |
| Single-cylinder quad | 34–255 | 4,080–30,600 |

The single-cylinder mapping especially deserves correction. Changing EQ alone will not fix that discrepancy. The subjective report of unrealistic sound is the user's; no listening comparison was performed for this research.

## Timing and pressure pulses

A four-stroke cylinder completes one combustion cycle every two crankshaft revolutions. Therefore:

```text
crank frequency = RPM / 60
single-cylinder cycle frequency = RPM / 120
mean firing-event frequency = cylinders × RPM / 120
```

The last expression is an average event rate, not a guarantee that a particular exhaust bank has equally spaced pulses. Four strokes and their crank angles are described in the [MathWorks engine timing model](https://www.mathworks.com/help/simulink/slref/modeling-engine-timing-using-triggered-subsystems.html); the firing-rate expression is stated explicitly in [NASA's reciprocating-engine vibration study](https://ntrs.nasa.gov/api/citations/19800013861/downloads/19800013861.pdf).

For a compact synthesis model, use a phase accumulator for one complete cylinder cycle:

```text
phase += (RPM / 120) / sampleRate
cylinderPhase[i] = fract(phase - firingAngle[i] / 720)
excitation = sum(gain[i] × pulse(cylinderPhase[i]))
```

An asymmetric attack/decay pulse is a better physical abstraction than an uninterrupted saw. A recent research model uses `E(p) = (1 - exp(-attack × p)) × exp(-decay × p)` to shape pressure release, sums cylinder-specific cycle phases, and couples noise to the pulses. It keeps exhaust resonators structurally fixed. These are useful design ideas without requiring its neural decoder or training system. The paper is a preprint evaluated mainly on procedural audio, so its reported performance is not proof of realism against arbitrary real recordings. [Doerfler and Wyse, PTR, §§III–IV and VI](https://arxiv.org/html/2603.09391v1).

## Exhaust, intake and mechanical sound

The Baldan engine architecture separately models intake, cylinder/mechanical vibration, and exhaust. Intake and exhaust use waveguides; turbulence is represented by filtered noise. The final source is a weighted sum of these components. This gives useful independent controls for an exterior, overhead listener. [Damiano et al., §3.1.2](https://link.springer.com/article/10.1186/s13636-024-00372-4).

Simple acoustic checks for idealized pipes are:

```text
open-open pipe:   f[n] = n × c / (2 × effectiveLength)
closed-open pipe: f[n] = (2n - 1) × c / (4 × effectiveLength)
```

`c` is sound speed in the gas. These boundary conditions are teaching approximations; a real hot exhaust with valves, junctions and mufflers is more complex. They provide plausible starting frequencies, not exact exhaust measurements. [UNSW pipe acoustics](https://phys.unsw.edu.au/jw/pipes.html).

For Scrim's first revision, use a few damped fixed-frequency resonances or a short generated impulse response. Pitch the firing pattern with RPM while leaving these spectral peaks mostly tied to the vehicle. Do not pitch the entire exhaust filtering with the crank rate. Separate intake breath, exhaust body, and a quiet mechanical layer. This is an implementation recommendation inferred from the component models above.

The Engine Simulator source offers another practical reference: its renderer removes DC, combines signal and its derivative, introduces air-noise modulation, convolves with an impulse response, and applies output leveling/antialias filtering. Its physics simulator is a substantially larger system than Scrim needs; use it to understand the signal path rather than importing the entire simulation. [First-party synthesizer source](https://github.com/ange-yaghi/engine-sim/blob/master/src/synthesizer.cpp).

## Load, idle and gear changes

RPM and load need separate controls. In an engine dynamics model, angular acceleration follows `J × dω/dt = engineTorque - loadTorque`; throttle and manifold pressure affect airflow. Thus equal RPM does not imply equal operating load. [MathWorks engine timing model, Throttle and Engine Dynamics](https://www.mathworks.com/help/simulink/slref/modeling-engine-timing-using-triggered-subsystems.html).

For this game's simplified drivetrain, retain presentation-only RPM state in each audio loop. Suggested behavior, **not an engineering model**:

1. Infer the engaged-gear target from road speed, wheel radius and gear/final-drive ratios: `wheelRPM = abs(speed) × 60 / (2π × wheelRadius)`, then `targetRPM = wheelRPM × gearRatio × finalDrive`. These expressions follow circumference and the definition of a gear ratio; clamp above idle while the coupling is engaged.
2. Smooth rising and falling RPM with separate time constants. Store current gear, use distinct up/down thresholds, and insert a brief load reduction during a shift. Avoid threshold chatter and an instantaneous pitch discontinuity. A low-cost alternative is to retain today's normalized speed mapping but add this state and hysteresis.
3. Let throttle primarily raise pulse energy, higher-frequency content and intake/exhaust turbulence. Distinguish overrun from positive drive. Do not make road speed itself control engine loudness.
4. Add modest, slowly varying idle RPM and cylinder amplitude modulation. Keep it strongest at idle and much smaller under load; avoid audible periodic vibrato. Use client-local noise only, with no gameplay RNG or sim changes.

Wavetable engine synthesis with RPM low-pass smoothing is also used by the [MathWorks engine-noise example](https://www.mathworks.com/help/audio/ug/model-engine-noise.html). This supports smoothing as an established technique, but does not prescribe Scrim's time constants.

## Tires and surfaces

Rolling texture should be independent of combustion. Surface texture and wetness, speed, tire load, and wheel torque all affect tire/pavement sound. [FHWA, Concrete Pavement Texturing, Sources of Roadway Noise](https://www.fhwa.dot.gov/pavement/pubs/hif17011.pdf).

The Harmonoise-inspired model uses filtered noise bands with per-band levels of the form `L(v,f) = a(f) + b(f) × log10(v/vRef)`, converted to amplitude with `10^(L/20)`. It can apply surface corrections. [Damiano et al., §3.1.1](https://link.springer.com/article/10.1186/s13636-024-00372-4).

For Scrim, a quiet speed-driven rolling-noise layer, with surface-dependent filters and gain, is an appropriate approximation; do not claim Harmonoise calibration without its coefficients. Retain a separate slip-driven screech. Fade rolling noise smoothly to zero at rest rather than evaluating a logarithm at zero. Gravel or rough ground should produce texture rather than the same sustained tire squeal as pavement. This last distinction is a sound-design recommendation.

## Recommended first implementation

Keep native WebAudio nodes so the existing offline rendering checks can exercise the same path:

- Add explicit RPM/cylinder data to each vehicle's audio look. Suggested **artistic starting ranges**: pickup 840–5,700 RPM; V8 diesel 650–3,000 RPM; single-cylinder quad 1,400–7,800 RPM. Retain the four-gear/CVT distinction. These are not manufacturer specifications.
- Build and cache a waveform for one 720° cycle from smooth pulses and cylinder phases. Convert it to Fourier coefficients once; drive an `OscillatorNode` using a `PeriodicWave` at `RPM/120`. Use distinct pulse shapes per engine family. This preserves cylinder identity while replacing the generic saw/sub timbre.
- Pass the excitation through separate exhaust/intake filters with vehicle-specific resonance, add restrained pulse-modulated noise and mechanical detail, and retain existing spatial attenuation, reverb send and audio guard.
- Keep oscillator phase continuous while RPM changes. Ease RPM/load parameters with `setTargetAtTime`. Avoid constructing nodes, wavetables, or source buffers every frame.

`PeriodicWave` accepts cosine/sine Fourier coefficients, and `setTargetAtTime` follows `value(t) = target + (initial - target) × exp(-(t-start)/timeConstant)`. These APIs support the proposed implementation directly. [W3C Web Audio, waveform generation](https://www.w3.org/TR/webaudio-1.0/#waveform-generation) and [parameter smoothing](https://www.w3.org/TR/webaudio-1.0/#dom-audioparam-settargetattime).

This proposal is a physically informed approximation, not a complete combustion or exhaust simulation. A shared full-engine waveform cannot reproduce every independently jittering cylinder or arbitrary physical exhaust; a future worklet or short convolution stage can deepen it if listening tests justify the cost.

## Validation needed

Render each vehicle at idle, light cruise, full throttle through shifts, throttle lift, reverse, engine stop, and a near/far pass. Compare equal-RPM light/heavy-load renders; they should differ in texture and level. Verify the cylinder timing mathematically, distinct gear up/down thresholds, finite output, headroom under four simultaneous engines, correct pause/stop cleanup, and no source leak. Reuse the audio guard/offline tooling and the desktop sound harness; no broad performance run is warranted for the initial native-node change.

Listen to the before/after clips at matched loudness on the actual desktop client. Spectral peaks and clean meters can validate construction and stability, but cannot establish that the user finds the result realistic.

## Implemented in this change

`src/audio/vehicle-engine-model.ts` builds Fourier coefficients for a complete 720° cylinder cycle, with smooth
pressure pulses and small cylinder-to-cylinder energy differences. `vehicle-engine.ts` plays separate exhaust
and intake waves, fixes each vehicle’s resonances in Hz, and adds quiet mechanical and turbulent noise.
The audio loop keeps gear hysteresis, RPM inertia, a brief shift unload and subtle idle variation; road speed
controls a separate surface-dependent rolling layer. The artistic RPM ranges above are now used.

Unit checks cover cycle structure, RPM ranges, gear hysteresis and load response. The three `engine-*` jobs
in `tools/render-sounds` exercise idle, acceleration, gears, overrun and stopping through the real audio chain.
These are inexpensive perceptual approximations, not a calibrated recording of a particular vehicle.
