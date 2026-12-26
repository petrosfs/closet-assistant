"""Trains the orientation weights (const ORI in index.html): is the outline of an item upright, upside down or on its side?
Data: Fashion-MNIST (MIT), all photos upright, e.g. from the npm package 'fashion-mnist' (src/clothes/0..9.json).
Usage: python3 fit_orient.py <folder with 0..9.json> <out.json>
Each group gets a small network (256 outline cells -> 24 -> 1 score); the four turns of a photo compete in a softmax."""
import json, sys, base64, numpy as np
from PIL import Image
SRC, OUT = sys.argv[1], sys.argv[2]
G = {'upper': [0, 2, 4, 6], 'pants': [1], 'dress': [3], 'bag': [8]}
rng = np.random.default_rng(0); Z = 16; H = 24; U = 56

def feat(m):
    ys, xs = np.where(m)
    if len(ys) < 60: return None
    a = m[ys.min():ys.max()+1, xs.min():xs.max()+1].astype(float); h, w = a.shape; s = max(h, w)
    b = np.zeros((s, s)); b[(s-h)//2:(s-h)//2+h, (s-w)//2:(s-w)//2+w] = a
    return np.asarray(Image.fromarray((b*255).astype(np.uint8)).resize((Z, Z), Image.BOX), dtype=float)/255

def load(c):
    d = json.load(open(f'{SRC}/{c}.json'))
    return np.array([x for x in d['data'] if len(x) == 784], dtype=np.uint8).reshape(-1, 28, 28)

def augment(x, body):
    """Bigger, tilted, stretched; clothes sometimes on a dress form (neck above, hips and a stand below)."""
    im = Image.fromarray(x).resize((U, U), Image.BILINEAR)
    P = Image.new('L', (96, 96)); P.paste(im, (20, 20))
    m = np.asarray(P) > 14
    if body and rng.random() < .5:
        m = m.copy(); ys, xs = np.where(m)
        if len(ys):
            y0, y1, cx = ys.min(), ys.max(), int(xs.mean()); w = max(2, int((xs.max()-xs.min())*rng.uniform(.06, .14)))
            m[max(0, y0-rng.integers(2, 8)):y0+5, cx-w:cx+w+1] = True
            hips = rng.integers(0, 14) if rng.random() < .6 else 0; hw = int((xs.max()-xs.min())*rng.uniform(.2, .35))
            m[y1-4:y1+hips, cx-hw:cx+hw+1] = True
            if rng.random() < .7: m[y1:y1+hips+rng.integers(0, 14), cx-1:cx+1] = True
    P = Image.fromarray((m*255).astype(np.uint8)).rotate(rng.uniform(-12, 12), Image.BILINEAR)
    P = P.resize((int(96*rng.uniform(.85, 1.15)), int(96*rng.uniform(.85, 1.15))), Image.BILINEAR)
    m = np.asarray(P) > 127
    return m[:, ::-1] if rng.random() < .5 else m

turns = lambda F: np.stack([np.rot90(F, k, axes=(1, 2)).reshape(len(F), -1) for k in range(4)], 1)  # [0] = upright
def soft(z): q = np.exp(z-z.max(1, keepdims=True)); return q/q.sum(1, keepdims=True)
out = {}
for g, cs in G.items():
    tr, te = [], []
    for c in cs:
        X = load(c); X = X[rng.permutation(len(X))]; n = int(len(X)*.85)
        for x in X[:n]: tr += [feat(augment(x, g in ('upper', 'dress'))) for _ in range(2)]
        te += [feat(np.asarray(Image.fromarray(x).resize((U, U), Image.BILINEAR)) > 14) for x in X[n:]]
    A = turns(np.array([f for f in tr if f is not None])); B = turns(np.array([f for f in te if f is not None]))
    W = rng.normal(0, .1, (H, Z*Z)); b = np.zeros(H); v = rng.normal(0, .3, H); P = [W, b, v]; m1 = [0*p for p in P]; m2 = [0*p for p in P]
    N = 5000
    for it in range(N):
        a = A[rng.integers(0, len(A), 256)]; h = np.maximum(0, a@W.T+b); q = soft(h@v); q[:, 0] -= 1; q /= len(a)
        gh = q[:, :, None]*v*(h > 0); gr = [np.einsum('nkh,nkd->hd', gh, a)+3e-4*W, gh.sum((0, 1)), np.einsum('nk,nkh->h', q, h)+3e-4*v]
        lr = .004*(1-it/N)
        for i in range(3):
            m1[i] = .9*m1[i]+.1*gr[i]; m2[i] = .999*m2[i]+.001*gr[i]**2
            P[i] -= lr*(m1[i]/(1-.9**(it+1)))/(np.sqrt(m2[i]/(1-.999**(it+1)))+1e-8)
    s = np.abs(W).max()/127; w8 = np.round(W/s).astype(np.int8); b = np.round(b, 3); v = np.round(v, 3)
    q = soft(np.maximum(0, B@(w8*s).T+b)@v)
    print(g, 'n', len(B), 'best of 4: %.3f' % (q.argmax(1) == 0).mean(), ' '.join('| p>=%.2f wrong %.4f found %.2f' % (t, (q[:, 1:].max(1) >= t).mean(), (q[:, 0] >= t).mean()) for t in (.9, .95, .98, .99)), flush=True)
    out[g] = {'s': round(float(s), 6), 'w': base64.b64encode(w8.tobytes()).decode(), 'b': b.tolist(), 'v': v.tolist()}
json.dump(out, open(OUT, 'w'), separators=(',', ':'))
