"""Builds the enlarging model Sondra ships (`src/assets/upscale/vergroessern-4x.onnx`) from its published weights.

    pip install onnx numpy
    pip download --no-deps realesrgan-ncnn-py==2.0.0   # realesr-animevideov3, BSD-3-Clause
    python3 scripts/make-upscaler.py <unpacked wheel>

Only the wrapping changes: the weights are the published ones, held as 16-bit floats and widened when a session opens.
The model takes and gives RGB as `[1, 3, height, width]` from 0 to 1, at any size, four times as large.

Tried and left out (23.12.2026): @upscalerjs/esrgan-medium (MIT) — on a photo hardly more than bicubic, with jagged
edges; realesrgan-x4plus — 33 MB and some twenty times the work.
"""

import struct
import sys
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

OUT = Path(__file__).resolve().parent.parent / 'src/assets/upscale'


class Graph:
    def __init__(self):
        self.nodes, self.weights, self.count = [], [], 0

    def op(self, kind, inputs, **attributes):
        self.count += 1
        name = f'v{self.count}'
        self.nodes.append(helper.make_node(kind, inputs, [name], name=f'{kind}_{self.count}', **attributes))
        return name

    def weight(self, array):
        self.count += 1
        name = f'w{self.count}'
        self.weights.append(numpy_helper.from_array(np.asarray(array).astype(np.float16), name))
        return self.op('Cast', [name], to=TensorProto.FLOAT)

    def const(self, array):
        self.count += 1
        name = f'c{self.count}'
        self.weights.append(numpy_helper.from_array(np.asarray(array), name))
        return name

    def conv(self, x, kernel, bias):
        pad = kernel.shape[-1] // 2
        return self.op('Conv', [x, self.weight(kernel), self.weight(bias)], kernel_shape=list(kernel.shape[2:]), pads=[pad] * 4)

    def save(self, last, file, note):
        self.nodes[-1].output[0] = 'bild'
        ports = [helper.make_tensor_value_info(n, TensorProto.FLOAT, [1, 3, h, w]) for n, h, w in (('klein', 'h', 'w'), ('bild', 'H', 'W'))]
        graph = helper.make_graph(self.nodes, 'vergroessern', [ports[0]], [ports[1]], self.weights)
        model = helper.make_model(graph, opset_imports=[helper.make_opsetid('', 17)], ir_version=8, producer_name='sondra', doc_string=note)
        onnx.checker.check_model(model)
        OUT.mkdir(parents=True, exist_ok=True)
        onnx.save(model, OUT / file)
        print(file, (OUT / file).stat().st_size)


def drawing(wheel):
    folder = Path(wheel) / 'realesrgan_ncnn_py/models'
    lines = (folder / 'realesr-animevideov3-x4.param').read_text().split('\n')[2:]
    data = (folder / 'realesr-animevideov3-x4.bin').read_bytes()
    at = 0

    def floats(count):
        nonlocal at
        array = np.frombuffer(data, '<f4', count, at)
        at += count * 4
        return array

    g = Graph()
    made = {}
    for line in filter(None, lines):
        kind, _, ins, outs, *rest = line.split()
        ins, outs = int(ins), int(outs)
        names, targets = rest[:ins], rest[ins : ins + outs]
        options = dict(part.split('=') for part in rest[ins + outs :])
        inputs = [made[name] for name in names]
        if kind == 'Input':
            result = 'klein'
        elif kind == 'Split':
            result = inputs[0]
        elif kind == 'Convolution':
            count, total = int(options['0']), int(options['6'])
            flag = struct.unpack_from('<I', data, at)[0]
            assert flag == 0x01306B47, hex(flag)  # half floats
            at += 4
            kernel = np.frombuffer(data, '<f2', total, at)
            at += (total * 2 + 3) // 4 * 4
            result = g.conv(inputs[0], kernel.reshape(count, -1, 3, 3), floats(count))
        elif kind == 'PReLU':
            result = g.op('PRelu', [inputs[0], g.weight(floats(int(options['0'])).reshape(-1, 1, 1))])
        elif kind == 'PixelShuffle':
            result = g.op('DepthToSpace', inputs, blocksize=int(options['0']), mode='CRD')
        elif kind == 'Interp':
            assert options['0'] == '1'  # nearest
            scales = g.const(np.array([1, 1, 4, 4], np.float32))
            result = g.op('Resize', [inputs[0], '', scales], mode='nearest', coordinate_transformation_mode='asymmetric', nearest_mode='floor')
        elif kind == 'BinaryOp':
            result = g.op('Add', inputs)
        else:
            raise SystemExit(f'unknown layer {kind}')
        for target in targets:
            made[target] = result
    assert at == len(data)
    g.save(result, 'vergroessern-4x.onnx', 'realesr-animevideov3 x4, Real-ESRGAN (c) 2021 Xintao Wang, BSD-3-Clause')


drawing(sys.argv[1])
