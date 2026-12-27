"""Local LLVC inference over stdin/stdout. Audio never leaves this machine."""
import os
import sys
import json
import base64
import time
import traceback
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

# Keep third-party library diagnostics away from the JSON protocol.
protocol = sys.stdout
sys.stdout = sys.stderr
os.environ['HF_HUB_OFFLINE'] = '1'
import numpy as np
import torch
from model import Net

torch.set_num_threads(max(1, min(4, (os.cpu_count() or 2) // 2)))
torch.set_grad_enabled(False)
root = sys.argv[1]
with open(os.path.join(root, 'config.json'), encoding='utf-8') as handle:
    config = json.load(handle)
model = Net(**config['model_params'])
checkpoint = torch.load(os.path.join(root, 'model.pth'), map_location='cpu', weights_only=True)
model.load_state_dict(checkpoint['model'])
model.eval()
enc, dec, out = model.init_buffers(1, torch.device('cpu'))
conv = model.convnet_pre.init_ctx_buf(1, torch.device('cpu')) if hasattr(model, 'convnet_pre') else None
front = torch.zeros(model.L * 2)
unit = model.L * model.dec_chunk_size
protocol.write(json.dumps({'ready': True, 'rate': 16000, 'unit': unit}) + '\n')
protocol.flush()
for line in sys.stdin:
    request = {}
    try:
        request = json.loads(line)
        raw = base64.b64decode(request['audio'], validate=True)
        if len(raw) != 1664 * 2:
            raise ValueError('Expected 1664 mono PCM16 samples')
        audio = np.frombuffer(raw, dtype='<i2').astype(np.float32) / 32768.0
        tensor = torch.from_numpy(audio)
        chunk = torch.cat([front, tensor])
        front = tensor[-model.L * 2:].clone()
        start = time.perf_counter()
        with torch.inference_mode():
            output, enc, dec, out, conv = model(chunk[None, None, :], enc, dec, out, conv, pad=not model.lookahead)
        samples = output.flatten().numpy()
        if len(samples) != 1664 or not np.isfinite(samples).all():
            raise ValueError('Invalid model output')
        result = (np.clip(samples, -1, 1) * 32767).astype('<i2')
        protocol.write(json.dumps({'id': request['id'], 'audio': base64.b64encode(result.tobytes()).decode('ascii'), 'ms': round((time.perf_counter() - start) * 1000, 1)}) + '\n')
        protocol.flush()
    except Exception as error:
        traceback.print_exc(file=sys.stderr)
        protocol.write(json.dumps({'id': request.get('id'), 'error': str(error)}) + '\n')
        protocol.flush()
