"""Build the local PAXALLAX motion-field graph from the original MIT Practical-RIFE release.
Only reads tensor records. No PyTorch, pickle.load, model scripts or network access.
Development dependency: numpy 2.2.6, onnx 1.19.1. Not required by the application.
"""
import io, hashlib, zipfile, pickletools, argparse
from pathlib import Path

import numpy as np
import onnx
from onnx import helper as h, numpy_helper as nphelper, TensorProto as T

SOURCES = {
    'e63d481b7ae5d4a4e6ad7ac5b410ff78f3bf7be3b51b2e38ca8152747abde5b4': 'train_log/flownet.pkl',
    '1fa9b9cda3d9b8c3e301359e2595960902f97bf926c08598b0e9957a3f3f760e': 'RIFEv4.26_0921/flownet.pkl',
}

def weights(src):
    data = Path(src).read_bytes()
    ckpt = SOURCES[hashlib.sha256(data).hexdigest()]
    tensor_archive = zipfile.ZipFile(io.BytesIO(zipfile.ZipFile(io.BytesIO(data)).read(ckpt)))
    # Read the flat PyTorch v2 state dict, stopping before module metadata.
    # GLOBALs remain strings. REDUCE only reshapes contiguous float32 data.
    stack, marks, table = [], [], {}
    for code, arg, _ in pickletools.genops(tensor_archive.read('archive/data.pkl')):
        op = code.name
        if op == 'PROTO':
            continue
        elif op == 'MARK':
            marks.append(len(stack))
        elif op in ('BININT', 'BININT1', 'BININT2', 'BINUNICODE', 'GLOBAL'):
            stack.append(arg)
        elif op == 'NEWFALSE':
            stack.append(False)
        elif op == 'EMPTY_TUPLE':
            stack.append(())
        elif op == 'TUPLE':
            i = marks.pop()
            stack[i:] = [tuple(stack[i:])]
        elif op == 'TUPLE1':
            stack[-1] = (stack[-1],)
        elif op in ('BINPUT', 'LONG_BINPUT'):
            table[arg] = stack[-1]
        elif op in ('BINGET', 'LONG_BINGET'):
            stack.append(table[arg])
        elif op == 'BINPERSID':
            typ, dtype, key, _, n = stack.pop()
            if typ != 'storage' or dtype != 'torch FloatStorage' or not key.isdigit():
                raise ValueError('Unknown storage record')
            a = np.frombuffer(tensor_archive.read('archive/data/'+key), '<f4')
            if len(a) != n:
                raise ValueError('Corrupt tensor')
            stack.append(a)
        elif op == 'REDUCE':
            args, label = stack.pop(), stack.pop()
            if label == 'collections OrderedDict' and not args:
                stack.append({})
            elif label == 'torch._utils _rebuild_tensor_v2':
                a, offset, shape, strides = args[:4]
                b = a.reshape(shape)
                if offset or not np.isfinite(b).all() or tuple(n//4 for n in b.strides) != strides:
                    raise ValueError('Unsupported layout')
                stack.append(b)
            else:
                raise ValueError(label)
        elif op == 'SETITEMS' and marks == [1]:
            return {k.removeprefix('module.'):v for k,v in zip(stack[1::2],stack[2::2])}
        else:
            raise ValueError(op)
    raise ValueError('No tensors')

def build(w, half=True, width='width', height='height', packed=False, part=None):
    if part and not packed:
        raise ValueError('Separate image features and flow require --packed')
    nodes, arrays, cache = [], [], {}
    def const(a, dtype=np.float32, key=None):
        a = np.asarray(a, dtype=dtype)
        if not key:
            key = (a.shape, a.dtype, a.tobytes())
        if key not in cache:
            name = 'w'+str(len(arrays))
            arrays.append(nphelper.from_array(a, name))
            cache[key] = name
        return cache[key]
    def op(kind, *args, name=None, **params):
        y = name or 'n'+str(len(nodes))
        nodes.append(h.make_node(kind, list(args), [y], **params))
        return y
    def image(name, c, a=height, b=width):
        return h.make_tensor_value_info(name, T.FLOAT, [1,c,a,b])
    def region(x,start,end):
        return op('Slice', x, const([start],np.int64), const([end],np.int64), const([1],np.int64))
    def resize(x, scale):
        if scale == 1:
            return x
        return op('Resize', x, '', const([1,1,scale,scale]), mode='linear', coordinate_transformation_mode='half_pixel')
    def warp(x, flow, scale):
        # Half-pixel downsampling by 4 or 8 reads exactly four adjacent
        # samples at each block center. Preserve those grid coordinates and
        # skip running the seven-channel warp on the discarded locations.
        uv = op('Add',grid,op('Mul',flow,'scale'))
        if packed and scale>2:
            k = scale//2
            parts = [op('Slice',uv,const([y,xp],np.int64),const([2147483647,2147483647],np.int64),
                        const([2,3],np.int64),const([scale,scale],np.int64))
                     for y in (k-1,k) for xp in (k-1,k)]
            uv = op('DepthToSpace',cat(*parts),blocksize=2,mode='DCR')
        return op('GridSample',x,op('Transpose',uv,perm=[0,2,3,1]),mode='bilinear',align_corners=1,padding_mode='border')
    def conv(x, prefix, stride=1, up=False, residual=False):
        kernel, bias = w[prefix+'.weight'], w[prefix+'.bias']
        if packed and prefix=='block4.lastconv.0':
            # Only the four flow channels and the visibility mask survive
            # the last shuffle. Earlier passes still need all hidden planes.
            kernel, bias = kernel[:,:20,:,:], bias[:20]
        if residual:
            # Fold channel scales into weights and bias offline.
            beta = w[prefix.rsplit('.',1)[0]+'.beta'].ravel()
            kernel, bias = kernel*beta[:,None,None,None], bias*beta
        dtype = np.float16 if half else np.float32
        y = op('ConvTranspose' if up else 'Conv',x,const(kernel,dtype,prefix),const(bias,dtype,prefix+'.bias'),
            pads=[1]*4,strides=[stride,stride],kernel_shape=list(kernel.shape[-2:]))
        if up:
            return y
        if residual:
            y = op('Add',y,x)
        return op('LeakyRelu',y,alpha=.2)
    def fp(x, small):
        return op('Cast',x,to=T.FLOAT16 if small else T.FLOAT) if half else x
    def head(x):
        x = fp(x,True)
        for i in range(3):
            x = conv(x,'encode.cnn'+str(i),2 if i==0 else 1)
        return fp(conv(x,'encode.cnn3',2,True),False)
    def cat(*xs):
        return op('Concat', *xs, axis=1)
    # Preserve the reference CPU graph. In the DirectML graph upload the
    # two padded RGBA8 inputs and a scalar clock instead of nine float planes.
    # Grid coordinates, optical displacements and resampling stay in float32.
    def pixel(name):
        x = op('Transpose',name,perm=[0,3,1,2])
        x = region(x,0,3)
        return op('Mul',op('Cast',x,to=T.FLOAT),const([np.float32(1/255)]))
    # Image encoding is independent of the time fraction and the other
    # frame. Keep the seven RGB + learned planes resident for adjacent pairs.
    def rgba(name):
        return h.make_tensor_value_info(name,T.UINT8,[1,height,width,4])
    if part == 'features':
        x = pixel('a')
        op('Concat',x,head(x),axis=1,name='features')
        graph=h.make_graph(nodes,'PAXALLAX image features',[rgba('a')],[image('features',7)],arrays)
        model=h.make_model(graph,producer_name='PAXALLAX',opset_imports=[h.make_opsetid('',17)],ir_version=9)
        onnx.checker.check_model(model,full_check=True)
        return model
    if part!='flow':
        images = [pixel(x) for x in ('a','b')] if packed else ['a','b']
    grid = 'grid'
    tm = 'time'
    if packed:
        shape = op('Gather',op('Shape','a'),const([0,0,2,3] if part=='flow' else [0,0,1,2],np.int64),axis=0)
        # The x ramp is the same in each row and the y ramp in each
        # column. Expand these two lossless vectors on the device.
        grid = cat(op('Expand','gx',shape),op('Expand','gy',shape))
        tm = op('Expand','time',shape)
    if part=='flow':
        both=['a','b']
    else:
        enc = [head(x) for x in images]
        both = [cat(x,f) for x,f in zip(images,enc)]
    flow = None
    for i, scale in enumerate([16,8,4,2,1]):
        prefix = 'block'+str(i)
        if flow is None:
            if part=='flow':
                a,b=[resize(z,1/scale) for z in both]
                x=cat(region(a,0,3),region(b,0,3),region(a,3,7),region(b,3,7),resize(tm,1/scale))
            else:
                x=cat(*[resize(z,1/scale) for z in images+enc+[tm]]) if packed else resize(cat(*images,*enc,tm),1/scale)
            x = fp(x,True)
        else:
            a,b = [warp(both[j],region(flow,j*2,j*2+2),scale) for j in range(2)]
            if not packed:
                surf = cat(region(a,0,3),region(b,0,3),region(a,3,7),region(b,3,7),tm,region(result,4,13))
            small = resize(flow,1/scale)
            if scale != 1:
                small = op('Mul',small,const([1/scale]))
            if packed:
                # Resize each stream before concatenating channels. The hidden
                # features pass to a grid at twice the previous scale. With
                # half-pixel bilinear sampling and dyadic scales, this avoids
                # the otherwise unused full-size 9-channel expansion.
                a,b = resize(a,1/min(scale,2)),resize(b,1/min(scale,2))
                time = resize(tm,1/scale)
                feature = resize(region(prev,4,13),2)
                a,b,small,time,feature = [fp(z,True) for z in (a,b,small,time,feature)]
                x = cat(region(a,0,3),region(b,0,3),region(a,3,7),region(b,3,7),time,feature,small)
            else:
                x = fp(cat(resize(surf,1/scale),small),True)
        for j in range(2):
            x = conv(x,prefix+'.conv0.'+str(j)+'.0',2)
        for j in range(8):
            x = conv(x,prefix+'.convblock.'+str(j)+'.conv',residual=True)
        x = conv(x,prefix+'.lastconv.0',2,True)
        prev = fp(op('DepthToSpace',x,blocksize=2,mode='CRD'),False)
        if packed and scale>=2:
            delta = resize(region(prev,0,4),scale)
        else:
            result = resize(prev,scale)
            delta = region(result,0,4)
        if scale!=1:
            delta = op('Mul',delta,const([scale]))
        flow = delta if flow is None else op('Add',flow,delta)
    mask = op('Sigmoid',region(result,4,5))
    op('Concat',flow,mask,axis=1,name='field')
    if packed:
        inputs = [image(x,7) if part=='flow' else rgba(x) for x in ('a','b')]
        inputs.extend([image('time',1,1,1),image('gx',1,1,width),image('gy',1,height,1),image('scale',2,1,1)])
    else:
        inputs = [image('a',3), image('b',3), image('time',1), image('grid',2), image('scale',2,1,1)]
    graph = h.make_graph(nodes,'PAXALLAX slow motion',inputs,[image('field',5)],arrays)
    model = h.make_model(graph,producer_name='PAXALLAX',opset_imports=[h.make_opsetid('',17)],ir_version=9)
    onnx.checker.check_model(model,full_check=True)
    return model

if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('model')
    parser.add_argument('output')
    parser.add_argument('--fp32',action='store_true')
    parser.add_argument('--packed', action='store_true', help='Build the DirectML RGBA8 graph')
    parser.add_argument('--part', choices=['features','flow'], help='Build one stage of the resident GPU pipeline')
    args=parser.parse_args()
    if args.part and not args.packed:
        parser.error('--part requires --packed')
    model = build(weights(args.model),not args.fp32,packed=args.packed,part=args.part)
    onnx.save(model,args.output)
    print(args.output,hashlib.sha256(Path(args.output).read_bytes()).hexdigest())
