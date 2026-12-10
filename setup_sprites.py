import os, sys, urllib.request, io
from collections import deque
from PIL import Image, ImageFilter
import numpy as np

SPRITES = {
    "aryan_neutral": "https://static.prod-images.emergentagent.com/jobs/1213dce0-53ad-4b72-8e0b-80415b6b1c5b/images/e2b53b70ddc043249c15440da79eda19d8910bfcc43d1957cf787fed606da87e.jpeg",
    "aryan_talk_open": "https://static.prod-images.emergentagent.com/jobs/1213dce0-53ad-4b72-8e0b-80415b6b1c5b/images/3cbb6ceddc75d88366775a74e139a6e0489e3d0e6be751f7ccec37bbe954b674.jpeg",
    "aryan_smile": "https://static.prod-images.emergentagent.com/jobs/1213dce0-53ad-4b72-8e0b-80415b6b1c5b/images/408d5a3da8652b98c6350d3e5366b372920030a2a47d3c92faf48fc73f2d2667.jpeg",
    "aryan_smile_open": "https://static.prod-images.emergentagent.com/jobs/1213dce0-53ad-4b72-8e0b-80415b6b1c5b/images/8f0b3754aea42bce512dfd919c6a15eab1fbc1ae8a65b25f8ef0fba9567483b6.jpeg",
    "aryan_laugh": "https://static.prod-images.emergentagent.com/jobs/1213dce0-53ad-4b72-8e0b-80415b6b1c5b/images/08cde044cc50b90f399ec2f9a4ba329d20655559b9203df4336a93e2dcba0b5f.jpeg",
    "aryan_surprised": "https://static.prod-images.emergentagent.com/jobs/1213dce0-53ad-4b72-8e0b-80415b6b1c5b/images/a41801f31917bf703bd50d080bc1504862b079d6a17627b0b350ce2e25f29432.jpeg",
    "aryan_thinking": "https://static.prod-images.emergentagent.com/jobs/1213dce0-53ad-4b72-8e0b-80415b6b1c5b/images/a662819e1eb132d72115d09039ee4e2d650c930da19687b05a26d6746163fd38.jpeg",
    "aryan_angry": "https://static.prod-images.emergentagent.com/jobs/1213dce0-53ad-4b72-8e0b-80415b6b1c5b/images/6395ca7934da6ded20366f47918e6d317454cae5b5ee1ca882509d6ab05fded9.jpeg",
    "aryan_tired": "https://static.prod-images.emergentagent.com/jobs/1213dce0-53ad-4b72-8e0b-80415b6b1c5b/images/59ac601a8e5bcf12de54b2d3104c32d6ab55c664e922633ff1173eb300d75435.jpeg",
    "aryan_determined": "https://static.prod-images.emergentagent.com/jobs/1213dce0-53ad-4b72-8e0b-80415b6b1c5b/images/3861b30329517eacb407e4919f3c2401408f6e83fe77dcbca7e7806f8a609551.jpeg",
}

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "frontend", "src", "assets")

def key_out(raw: bytes) -> Image.Image:
    img = Image.open(io.BytesIO(raw)).convert("RGB")
    a = np.array(img).astype(int)
    R, G, B = a[..., 0], a[..., 1], a[..., 2]
    magenta = (R > 150) & (B > 150) & (G < 120) & (np.abs(R - B) < 90)
    h, w = magenta.shape
    visited = np.zeros((h, w), bool)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if magenta[y, x] and not visited[y, x]:
                visited[y, x] = True; q.append((y, x))
    for y in range(h):
        for x in (0, w - 1):
            if magenta[y, x] and not visited[y, x]:
                visited[y, x] = True; q.append((y, x))
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and magenta[ny, nx] and not visited[ny, nx]:
                visited[ny, nx] = True; q.append((ny, nx))
    alpha = np.where(visited, 0, 255).astype(np.uint8)
    am = Image.fromarray(alpha, "L").filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1.0))
    rgba = img.convert("RGBA"); rgba.putalpha(am)
    ys, xs = np.where(np.array(am) > 10)
    if len(xs) == 0 or len(ys) == 0:
        return rgba
    pad = 14
    box = (max(xs.min() - pad, 0), max(ys.min() - pad, 0), min(xs.max() + pad, w), min(ys.max() + pad, h))
    return rgba.crop(box)

def main():
    os.makedirs(OUT, exist_ok=True)
    for name, url in SPRITES.items():
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        raw = urllib.request.urlopen(req, timeout=120).read()
        sprite = key_out(raw)
        path = os.path.join(OUT, f"{name}.png")
        sprite.save(path)
        print("ok", name, sprite.size)

if __name__ == "__main__":
    main()
