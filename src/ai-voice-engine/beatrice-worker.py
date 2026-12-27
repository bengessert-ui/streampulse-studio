"""Optional Beatrice/JVS adapter. Native API: prj-beatrice/beatrice-vst.
The JVS pack requires non-commercial use. No microphone/device control here.
"""
import os
import sys
import ctypes as c
import json
import base64
import array
import time
import math
import tomllib
import statistics

root = sys.argv[1]
speaker = int(sys.argv[2])
pitch_match = len(sys.argv) < 4 or sys.argv[3] != '0'
with open(os.path.join(root, 'beatrice_paraphernalia_jvs.toml'), 'rb') as handle:
    target_pitch = float(tomllib.load(handle)['voice'][str(speaker)]['average_pitch'])
# Official Beatrice mapping: quantized pitch = (MIDI note - 33) * 8.
target_bin = (target_pitch - 33.0) * 8.0
lib = c.CDLL(os.path.join(root, 'beatrice.dll'))
FloatPtr = c.POINTER(c.c_float)

def bind(name, args, result=None):
    fn = getattr(lib, 'Beatrice20rc0_' + name)
    fn.argtypes = args
    fn.restype = result
    return fn

objects = []
def component(kind, filename):
    create = bind('Create' + kind, [], c.c_void_p)
    obj = create()
    if not obj:
        raise RuntimeError('Native component could not be created: ' + kind)
    objects.append((kind, obj))
    read = bind('Read' + kind + 'Parameters', [c.c_void_p, c.c_char_p], c.c_int)
    if read(obj, os.path.join(root, filename).encode('utf-8')) != 0:
        raise RuntimeError('Model component could not be loaded: ' + filename)
    return obj

contexts = []
def context(kind):
    obj = bind('Create' + kind, [], c.c_void_p)()
    if not obj:
        raise RuntimeError('Native context could not be created: ' + kind)
    contexts.append((kind, obj))
    return obj

try:
    phone = component('PhoneExtractor', 'phone_extractor.bin')
    pitch = component('PitchEstimator', 'pitch_estimator.bin')
    wave = component('WaveformGenerator', 'waveform_generator.bin')
    setter = component('EmbeddingSetter', 'embedding_setter.bin')
    pc = context('PhoneContext1'); fc = context('PitchContext1'); wc = context('WaveformContext1'); ec = context('EmbeddingContext')
    count = c.c_int()
    spath = os.path.join(root, 'speaker_embeddings.bin').encode('utf-8')
    if bind('ReadNSpeakers', [c.c_char_p, c.POINTER(c.c_int)], c.c_int)(spath, c.byref(count)) != 0:
        raise RuntimeError('Speaker list could not be read')
    if not 0 <= speaker < count.value or count.value > 200:
        raise ValueError('Unknown target speaker')
    codes = (c.c_float * (count.value * 512 * 128))()
    additive = (c.c_float * (count.value * 256))()
    formants = (c.c_float * (9 * 256))()
    keys = (c.c_float * (count.value * 384 * 128))()
    if bind('ReadSpeakerEmbeddings', [c.c_char_p, FloatPtr, FloatPtr, FloatPtr, FloatPtr], c.c_int)(spath, codes, additive, formants, keys) != 0:
        raise RuntimeError('Speaker embeddings could not be read')
    def pointer(buffer, offset):
        return c.cast(c.byref(buffer, offset * c.sizeof(c.c_float)), FloatPtr)
    bind('SetCodebook', [c.c_void_p, FloatPtr])(pc, pointer(codes, speaker * 512 * 128))
    bind('SetAdditiveSpeakerEmbedding', [c.c_void_p, FloatPtr, c.c_void_p, c.c_void_p])(setter, pointer(additive, speaker * 256), ec, wc)
    bind('RegisterKeyValueSpeakerEmbedding', [c.c_void_p, FloatPtr, c.c_void_p])(setter, pointer(keys, speaker * 384 * 128), ec)
    for block in range(4):
        bind('SetKeyValueSpeakerEmbedding', [c.c_void_p, c.c_int, c.c_void_p, c.c_void_p])(setter, block, ec, wc)
    bind('SetFormantShiftEmbedding', [c.c_void_p, FloatPtr, c.c_void_p, c.c_void_p])(setter, pointer(formants, 4 * 256), ec, wc)
    extract = bind('ExtractPhone1', [c.c_void_p, FloatPtr, FloatPtr, c.c_void_p])
    estimate = bind('EstimatePitch1', [c.c_void_p, FloatPtr, c.POINTER(c.c_int), FloatPtr, c.c_void_p])
    generate = bind('GenerateWaveform1', [c.c_void_p, FloatPtr, c.POINTER(c.c_int), FloatPtr, FloatPtr, c.c_void_p])
    audio = (c.c_float * 160)(); features = (c.c_float * 128)(); pf = (c.c_float * 4)(); synthesized = (c.c_float * 240)()
    pending = []
    output = [0.0] * 160  # one native frame of fixed startup buffering
    voiced_pitch = []
    source_center = None
    pitch_offset = 0.0
    print(json.dumps({'ready': True, 'rate': 16000, 'speakers': count.value, 'speaker': speaker, 'pitchMatch': pitch_match}), flush=True)
    for line in sys.stdin:
        request = {}
        try:
            request = json.loads(line)
            raw = base64.b64decode(request['audio'], validate=True)
            if len(raw) != 3328:
                raise ValueError('Expected 1664 mono PCM16 samples')
            source = array.array('h'); source.frombytes(raw)
            pending.extend(value / 32768.0 for value in source)
            start = time.perf_counter()
            consumed = 0
            while len(pending) - consumed >= 160:
                for i in range(160):
                    audio[i] = pending[consumed + i]
                consumed += 160
                pitch_bin = c.c_int()
                extract(phone, audio, features, pc)
                estimate(pitch, audio, c.byref(pitch_bin), pf, fc)
                energy = sum(value * value for value in audio) / 160
                if pitch_match and pitch_bin.value > 8 and energy > 0.000064:
                    if len(voiced_pitch) < 120:
                        voiced_pitch.append(pitch_bin.value)
                    if len(voiced_pitch) >= 20:
                        source_center = statistics.median(voiced_pitch)
                if pitch_match and source_center is not None:
                    desired_offset = max(-96.0, min(96.0, target_bin - source_center))
                    pitch_offset += 0.03 * (desired_offset - pitch_offset)
                    pitch_bin.value = max(1, min(447, round(pitch_bin.value + pitch_offset)))
                generate(wave, features, c.byref(pitch_bin), pf, synthesized, wc)
                for i in range(160):
                    position = i * 1.5
                    base = int(position); fraction = position - base
                    value = synthesized[base] * (1 - fraction) + synthesized[min(base + 1, 239)] * fraction
                    output.append(value if math.isfinite(value) else 0)
            pending = pending[consumed:]
            if len(output) < 1664:
                raise RuntimeError('Insufficient converted audio')
            samples = array.array('h', (int(round(max(-1, min(1, value)) * 32767)) for value in output[:1664]))
            output = output[1664:]
            print(json.dumps({'id': request['id'], 'audio': base64.b64encode(samples.tobytes()).decode('ascii'), 'ms': round((time.perf_counter() - start) * 1000, 1), 'pitchShift': round(pitch_offset / 8.0, 2)}), flush=True)
        except Exception as error:
            print(json.dumps({'id': request.get('id'), 'error': str(error)}), flush=True)
finally:
    for kind, obj in reversed(contexts):
        bind('Destroy' + kind, [c.c_void_p])(obj)
    for kind, obj in reversed(objects):
        bind('Destroy' + kind, [c.c_void_p])(obj)
