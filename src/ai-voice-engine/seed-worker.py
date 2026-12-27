"""Local-only Seed-VC worker. GPL-3.0-or-later. No audio devices or network."""
import base64
import json
import sys
import traceback
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
protocol = sys.stdout
sys.stdout = sys.stderr
from seed_runtime import SeedEngine
import numpy as np

def emit(value):
    protocol.write(json.dumps(value) + '\n')
    protocol.flush()

try:
    engine = SeedEngine(sys.argv[1], int(sys.argv[2]) if len(sys.argv)>2 else 0)
    emit({'ready': True, 'speaker': engine.speaker, 'speakers': 100,
          'inputSamples': engine.input_samples, 'outputSamples': engine.output_samples,
          'inputRate': engine.input_rate, 'rate': engine.rate,
          'warmMs': round(engine.last_ms, 1)})
except Exception as error:
    traceback.print_exc(file=sys.stderr)
    emit({'error': str(error)})
    sys.exit(1)

for line in sys.stdin:
    request = {}
    try:
        if len(line) > 65536: raise ValueError('Audio request too large')
        request = json.loads(line)
        if request.get('action') == 'select':
            engine.select_speaker(request['speaker'])
            emit({'id': request['id'], 'speaker': engine.speaker, 'selected': True})
            continue
        raw = base64.b64decode(request['audio'], validate=True)
        if len(raw) != engine.input_samples * 2: raise ValueError('Invalid AI audio block length')
        samples = np.frombuffer(raw, dtype='<i2').astype(np.float32) / 32768.0
        result = (engine.convert(samples) * 32767).astype('<i2')
        emit({'id': request['id'], 'audio': base64.b64encode(result.tobytes()).decode('ascii'),
              'ms': round(engine.last_ms, 1), 'rate': engine.rate})
    except Exception as error:
        traceback.print_exc(file=sys.stderr)
        emit({'id': request.get('id'), 'error': str(error)})
