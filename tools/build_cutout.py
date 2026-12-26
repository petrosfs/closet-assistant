# Builds models/cutout-encoder.onnx and models/cutout-decoder.onnx from the MobileSAM model (Apache-2.0).
# pip install onnx onnxruntime sympy ; npm pack liyu_sam@1.0.0 (ships the ONNX export of MobileSAM) and unpack it, then:
#   python3 tools/build_cutout.py <folder with mobile_sam_image_encoder.onnx and sam_mask_decoder_multi.onnx> models
import os, sys, tempfile, onnx
from onnxruntime.quantization import quantize_dynamic, QuantType
src, out = sys.argv[1:3]
tmp = tempfile.mkdtemp()
# the full-size masks are not needed: the app enlarges the small ones itself
d = os.path.join(tmp, 'd.onnx')
onnx.utils.extract_model(os.path.join(src, 'sam_mask_decoder_multi.onnx'), d,
    ['image_embeddings', 'point_coords', 'point_labels', 'mask_input', 'has_mask_input'], ['iou_predictions', 'low_res_masks'])
for a, b in ((os.path.join(src, 'mobile_sam_image_encoder.onnx'), 'cutout-encoder.onnx'), (d, 'cutout-decoder.onnx')):
    quantize_dynamic(a, os.path.join(out, b), op_types_to_quantize=['MatMul', 'Gemm'], weight_type=QuantType.QUInt8)
    print(b, os.path.getsize(os.path.join(out, b)))
