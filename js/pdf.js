// Minimalny zapis PDF bez bibliotek. Linie i tła są wektorowe, a teksty to
// obrazy 600 dpi, dzięki czemu polskie znaki działają bez osadzania fontu.
(function () {
  'use strict';
  const { measure, FONT } = window.HP.layout;

  const PT = 72 / 25.4; // punkty na mm
  const PX = 600 / 25.4; // piksele na mm przy 600 dpi
  const n = (v) => String(+v.toFixed(3));
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const pdfColor = (hex) => rgb(hex).map((v) => n(v / 255)).join(' ');

  async function deflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  /** Rysuje tekst na canvasie i zwraca kanał alfa z wymiarami w pikselach. */
  function rasterize(s) {
    const pad = 4;
    const fontPx = s.size * PX;
    const width = Math.max(1, Math.ceil(measure(s.text, s.size, s.bold) * PX) + 2 * pad);
    const ascent = Math.ceil(fontPx * 1.1) + pad;
    const height = ascent + Math.ceil(fontPx * 0.35) + pad;
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.font = `${s.bold ? 700 : 400} ${fontPx}px ${FONT}`;
    ctx.fillText(s.text, pad, ascent);
    const data = ctx.getImageData(0, 0, width, height).data;
    const alpha = new Uint8Array(width * height);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
    return { width, height, pad, descent: height - ascent, alpha };
  }

  async function build(page, title) {
    const enc = new TextEncoder();
    const objects = []; // objects[i] = lista fragmentów obiektu o numerze i + 1
    const add = (...parts) => objects.push(parts);
    const stream = (dict, bytes) => add(`<< ${dict} /Length ${bytes.length} >>\nstream\n`, bytes, '\nendstream');

    // 1: katalog, 2: strony, 3: strona, 4: treść, 5: informacje. Obrazy od 6.
    for (let i = 0; i < 5; i++) add('');

    const ops = [];
    const images = new Map();
    const Y = (mm) => (page.H - mm) * PT;

    // Prostokąt z zaokrąglonymi rogami z krzywych Béziera
    const roundPath = ({ x, y, w, h, r }) => {
      const p = (px, py) => `${n(px * PT)} ${n(Y(py))}`;
      const c = r * 0.4477; // odległość punktu kontrolnego od rogu
      const [x2, y2] = [x + w, y + h];
      return [
        `${p(x + r, y)} m ${p(x2 - r, y)} l ${p(x2 - c, y)} ${p(x2, y + c)} ${p(x2, y + r)} c`,
        `${p(x2, y2 - r)} l ${p(x2, y2 - c)} ${p(x2 - c, y2)} ${p(x2 - r, y2)} c`,
        `${p(x + r, y2)} l ${p(x + c, y2)} ${p(x, y2 - c)} ${p(x, y2 - r)} c`,
        `${p(x, y + r)} l ${p(x, y + c)} ${p(x + c, y)} ${p(x + r, y)} c h`,
      ].join(' ');
    };

    for (const s of page.shapes) {
      if (s.t === 'clip') ops.push(`q ${roundPath(s)} W n`);
      else if (s.t === 'unclip') ops.push('Q');
      else if (s.t === 'outline') ops.push(`${s.fill ? pdfColor(s.fill) + ' rg ' : ''}${pdfColor(s.color)} RG ${n(s.lw * PT)} w ${roundPath(s)} ${s.fill ? 'B' : 'S'}`);
      else if (s.t === 'rect') {
        ops.push(`${pdfColor(s.fill)} rg ${n(s.x * PT)} ${n(Y(s.y + s.h))} ${n(s.w * PT)} ${n(s.h * PT)} re f`);
      } else if (s.t === 'line') {
        ops.push(`2 J ${pdfColor(s.color)} RG ${n(s.w * PT)} w ${n(s.x1 * PT)} ${n(Y(s.y1))} m ${n(s.x2 * PT)} ${n(Y(s.y2))} l S`);
      } else {
        const key = [s.text, s.size.toFixed(3), s.bold, s.color].join('|');
        let img = images.get(key);
        if (!img) {
          img = rasterize(s);
          const [r, g, b] = rgb(s.color);
          const solid = new Uint8Array(img.width * img.height * 3);
          for (let i = 0; i < solid.length; i += 3) { solid[i] = r; solid[i + 1] = g; solid[i + 2] = b; }
          const common = `/Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /BitsPerComponent 8 /Filter /FlateDecode`;
          stream(`${common} /ColorSpace /DeviceGray`, await deflate(img.alpha));
          stream(`${common} /ColorSpace /DeviceRGB /SMask ${objects.length} 0 R`, await deflate(solid));
          img.id = objects.length;
          images.set(key, img);
        }
        const k = PT / PX;
        const w = img.width * k;
        const h = img.height * k;
        const textW = measure(s.text, s.size, s.bold) * PT;
        const along = -img.pad * k - { left: 0, center: textW / 2, right: textW }[s.align];
        const up = -img.descent * k;
        const ax = s.x * PT;
        const ay = Y(s.y);
        const m = s.vertical
          ? [0, w, -h, 0, ax - up, ay + along]
          : [w, 0, 0, h, ax + along, ay + up];
        ops.push(`q ${m.map(n).join(' ')} cm /I${img.id} Do Q`);
      }
    }

    const utf16 = 'FEFF' + Array.from({ length: title.length }, (_, i) => title.charCodeAt(i).toString(16).padStart(4, '0')).join('');
    const xobjects = [...images.values()].map((i) => `/I${i.id} ${i.id} 0 R`).join(' ');
    const content = await deflate(enc.encode(ops.join('\n')));
    objects[0] = ['<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>'];
    objects[1] = ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'];
    objects[2] = [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(page.W * PT)} ${n(page.H * PT)}] /Contents 4 0 R /Resources << /XObject << ${xobjects} >> >> >>`];
    objects[3] = [`<< /Filter /FlateDecode /Length ${content.length} >>\nstream\n`, content, '\nendstream'];
    objects[4] = [`<< /Title <${utf16}> /Producer (habit-print) >>`];

    const out = [];
    let offset = 0;
    const write = (p) => {
      const b = typeof p === 'string' ? enc.encode(p) : p;
      out.push(b);
      offset += b.length;
    };
    write('%PDF-1.4\n');
    write(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    const offsets = objects.map((parts, i) => {
      const at = offset;
      write(`${i + 1} 0 obj\n`);
      parts.forEach(write);
      write('\nendobj\n');
      return at;
    });
    const xref = offset;
    write(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
    offsets.forEach((o) => write(`${String(o).padStart(10, '0')} 00000 n \n`));
    write(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(out, { type: 'application/pdf' });
  }

  window.HP.pdf = { build };
})();
