import { writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const urls = {
  "loop-home.png": "https://cdn-ak.f.st-hatena.com/images/fotolife/j/jbs_nhidaka/20241227/20241227175628.png",
  "loop-1.png": "https://cdn.sanity.io/images/alowdh95/production/22d241ba9cff2dd2d25de44df71ff3ef713c9ad6-2600x1440.png",
  "loop-2.png": "https://cdn.sanity.io/images/alowdh95/production/e953e0e1c978ff14402557ef5f096a036b40642c-2600x1440.png",
  "loop-3.png": "https://cdn.sanity.io/images/alowdh95/production/19ef36a06d38dba821565467ecd82a5efb3db728-2600x1440.png",
  "loop-4.png": "https://cdn.sanity.io/images/alowdh95/production/279f647b8b7f1716d0d5649343ff24706af78e10-2600x1440.png",
  "loop-5.png": "https://cdn.sanity.io/images/alowdh95/production/8c0eb405c36953829113d90f143bfc4118543462-2600x1440.png",
};

const dir = join(tmpdir(), "tn-refs");
const { mkdir } = await import("node:fs/promises");
await mkdir(dir, { recursive: true });
for (const [name, url] of Object.entries(urls)) {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`status ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const target = join(dir, name);
    await writeFile(target, buf);
    console.log("ok", target, buf.length);
  } catch (error) {
    console.log("fail", name, error.message);
  }
}
