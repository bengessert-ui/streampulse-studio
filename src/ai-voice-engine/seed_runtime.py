"""StreamPulse's local Seed-VC process adapter. GPL-3.0-or-later.

The separately downloaded, pinned upstream source and its license remain intact
in source.zip. Unused training/plotting dependencies are imported lazily in memory.
No audio devices or network connections are opened by this module.
"""
import os
import sys
import types
import time
import zipfile
from pathlib import Path

class SeedEngine:
    def __init__(self, root, speaker=0, block_ms=240):
        self.root = Path(root).resolve()
        self.rate, self.input_rate = 22050, 16000
        self.block_frames = block_ms // 20
        if block_ms not in (240, 320, 400): raise ValueError('Invalid AI block size')
        self.input_samples = self.block_frames * 320
        self.output_samples = self.block_frames * 441
        os.environ.update(HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1',
                          HF_HUB_DISABLE_TELEMETRY='1', OMP_NUM_THREADS='4')
        import torch
        import numpy as np
        import torchaudio
        import soundfile as sf
        import yaml
        self.torch, self.np = torch, np
        self.audio_lib, self.sf = torchaudio, sf
        torch.set_grad_enabled(False)
        torch.set_num_threads(4)
        if not torch.cuda.is_available(): raise RuntimeError('Diese KI benötigt eine unterstützte NVIDIA-Grafikkarte.')
        free, _ = torch.cuda.mem_get_info()
        if free < 2500 * 1024**2: raise RuntimeError('Für die KI sind mindestens 2,5 GB freier Grafikspeicher nötig. Andere GPU-Anwendungen schließen und erneut starten.')
        source = self.root / 'source/seed-vc-51383efd921027683c89e5348211d93ff12ac2a8'
        regulator = source / 'modules/length_regulator.py'
        # Adapt the original archived module in memory. Repeated starts must not
        # re-edit the installed source or accumulate indentation changes.
        with zipfile.ZipFile(self.root / 'source.zip') as archive:
            text = archive.read('seed-vc-51383efd921027683c89e5348211d93ff12ac2a8/modules/length_regulator.py').decode('utf-8')
            utils_text = archive.read('seed-vc-51383efd921027683c89e5348211d93ff12ac2a8/modules/bigvgan/utils.py').decode('utf-8')
        old = 'from dac.nn.quantize import VectorQuantize\n'
        if old in text:
            text = text.replace(old, '')
            text = text.replace('                self.vq = VectorQuantize(',
                '                from dac.nn.quantize import VectorQuantize\n                self.vq = VectorQuantize(')
        os.chdir(source)
        sys.path.insert(0, str(source))
        code = (source / 'real-time-gui.py').read_text(encoding='utf-8').split('\ndef printt(')[0]
        self.module = types.ModuleType('streampulse_seed_inference')
        exec(compile(code, str(source / 'real-time-gui.py'), 'exec'), self.module.__dict__)
        regulator_module=types.ModuleType('modules.length_regulator')
        regulator_module.__file__=str(regulator)
        regulator_module.__package__='modules'
        sys.modules['modules.length_regulator']=regulator_module
        exec(compile(text,str(regulator),'exec'),regulator_module.__dict__)
        # Inference needs init_weights/get_padding, not plotting. Preserve those
        # functions verbatim while making the two plotting imports lazy.
        for line in ['import matplotlib\n','matplotlib.use("Agg")\n','import matplotlib.pylab as plt\n']:
            utils_text=utils_text.replace(line,'')
        utils_text=utils_text.replace('    fig, ax = plt.subplots(',
            '    import matplotlib\n    matplotlib.use("Agg")\n    import matplotlib.pylab as plt\n    fig, ax = plt.subplots(')
        import importlib
        importlib.import_module('modules.bigvgan')
        utils_module=types.ModuleType('modules.bigvgan.utils')
        utils_module.__file__=str(source/'modules/bigvgan/utils.py')
        utils_module.__package__='modules.bigvgan'
        sys.modules['modules.bigvgan.utils']=utils_module
        exec(compile(utils_text,utils_module.__file__,'exec'),utils_module.__dict__)
        self.module.device = torch.device('cuda')
        self.module.print = lambda *args, **kwargs: None
        # tqdm is used in the flow solver, not in the realtime entry-point.
        import modules.flow_matching as flow_matching
        flow_matching.tqdm = lambda iterable, *args, **kwargs: iterable
        def local_model(repo, filename, config_filename=None):
            if repo != 'funasr/campplus' or filename != 'campplus_cn_common.bin':
                raise RuntimeError('Unexpected model request; network inference is disabled')
            return str(self.root / 'components/campplus/campplus_cn_common.bin')
        self.module.load_custom_model_from_hf = local_model
        config = yaml.safe_load((self.root / 'components/seed/config.yml').read_text(encoding='utf-8'))
        config['model_params']['speech_tokenizer']['name'] = str(self.root / 'components/whisper')
        config['model_params']['vocoder']['name'] = str(self.root / 'components/bigvgan')
        configured = self.root / 'runtime-config.yml'
        configured.write_text(yaml.safe_dump(config), encoding='utf-8')
        self.models = self.module.load_models(types.SimpleNamespace(fp16=True,
            checkpoint_path=str(self.root / 'components/seed/model.pth'), config_path=str(configured)))
        estimator = self.models[0].cfm.estimator
        self.graph_state = {}
        self.original_forward = estimator.forward
        estimator.forward = self.graph_forward
        self.references = __import__('json').loads((self.root / 'references.json').read_text(encoding='utf-8'))['voices']
        self.overlap, self.zc = 882, 441
        self.fade = torch.sin(torch.linspace(0, 1, self.overlap, device='cuda') * np.pi/2).square()
        self.select_speaker(speaker)

    def select_speaker(self, speaker):
        torch, np = self.torch, self.np
        if not isinstance(speaker, int) or not 0 <= speaker < len(self.references): raise ValueError('Unknown reference voice')
        self.speaker = speaker
        self.reference_name = self.references[speaker]['speaker']
        self.reference, ref_rate = self.sf.read(self.root / 'references' / self.references[speaker]['file'], dtype='float32')
        if ref_rate != self.rate or self.reference.ndim != 1: raise ValueError('Invalid reference audio')
        self.reference = self.reference[:self.rate*8]
        self.reset()
        # Compile library kernels and verify graph/eager equivalence before READY.
        warm = self.audio_lib.functional.resample(torch.from_numpy(self.reference.copy()), self.rate, 16000).numpy()
        warm = np.resize(warm, self.input_samples)
        self.convert(warm)
        self.convert(warm)
        self.reset()  # No reference speech or warm-up audio can leak to the user.

    def reset(self):
        self.rolling = self.torch.zeros((125+self.block_frames+3+1)*320, device='cuda')
        self.previous = self.torch.zeros(self.overlap, device='cuda')

    def graph_forward(self, *args):
        torch = self.torch
        # InferenceMode must be disabled consistently for all CUDA graph state.
        with torch.inference_mode(False):
            state = self.graph_state
            key = tuple((tuple(value.shape), value.dtype) for value in args)
            if state.get('key') != key:
                state.clear()
                static = tuple(value.clone() for value in args)
                globals_ = self.original_forward.__func__.__globals__
                original_mask = globals_['sequence_mask']
                estimator = self.models[0].cfm.estimator
                length = args[0].shape[-1] + estimator.style_as_token + estimator.time_as_token
                if int(args[2].max()) + estimator.style_as_token + estimator.time_as_token != length:
                    raise RuntimeError('Unexpected diffusion mask length')
                globals_['sequence_mask'] = lambda values, max_length=None: original_mask(values, length if max_length is None else max_length)
                stream = torch.cuda.Stream()
                stream.wait_stream(torch.cuda.current_stream())
                try:
                    with torch.cuda.stream(stream), torch.autocast('cuda', dtype=torch.float16, cache_enabled=False):
                        for _ in range(3): self.original_forward(*static)
                    torch.cuda.current_stream().wait_stream(stream)
                    graph = torch.cuda.CUDAGraph()
                    with torch.cuda.graph(graph), torch.autocast('cuda', dtype=torch.float16, cache_enabled=False):
                        result = self.original_forward(*static)
                finally: globals_['sequence_mask'] = original_mask
                state.update(key=key, static=static, graph=graph, result=result)
            for value, target in zip(args, state['static']): target.copy_(value)
            state['graph'].replay()
            if not state.get('verified'):
                torch.testing.assert_close(state['result'], self.original_forward(*args), atol=1e-3, rtol=1e-3)
                state['verified'] = True
            return state['result'].clone()

    def convert(self, samples):
        torch, np = self.torch, self.np
        samples = np.asarray(samples, dtype=np.float32)
        if samples.shape != (self.input_samples,) or not np.isfinite(samples).all(): raise ValueError('Invalid AI input block')
        self.rolling = torch.cat([self.rolling[self.input_samples:], torch.from_numpy(samples.copy()).to('cuda')])
        start = time.perf_counter()
        with torch.no_grad():
            converted = self.module.custom_infer(self.models, self.reference, self.reference_name,
                self.rolling, self.input_samples, 125, 1, self.block_frames+3, 10, 0.7, 5.0, 2.0).float()
            segment = converted[None,None,:self.overlap+self.zc]
            numerator = torch.nn.functional.conv1d(segment, self.previous[None,None,:])
            denominator = torch.nn.functional.conv1d(segment.square(), torch.ones(1,1,self.overlap,device='cuda')).add(1e-8).sqrt()
            alignment = torch.argmax(numerator/denominator).item()
            converted = converted[alignment:].clone()
            converted[:self.overlap] = converted[:self.overlap]*self.fade + self.previous*(1-self.fade)
            self.previous = converted[self.output_samples:self.output_samples+self.overlap].clone()
            output = converted[:self.output_samples].cpu().numpy()
        if output.shape != (self.output_samples,) or not np.isfinite(output).all(): raise RuntimeError('Invalid AI output')
        self.last_ms = (time.perf_counter()-start)*1000
        return np.clip(output, -1, 1)
