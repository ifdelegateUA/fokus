'use strict';
// Нічне місто на лендінгу. Будинки щоразу однакові, бо числа беруться з постійного зерна.
(() => {
  const LAYERS = [['#23243c', 0.5, 0], ['#191a2b', 0.36, 0.1], ['#0b0c14', 0.2, 0.26]]; // колір, висота, частка світлих вікон
  const drawn = new WeakMap();

  function draw(canvas) {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const scale = Math.min(devicePixelRatio || 1, 2);
    const key = [width, height, scale].join();
    if (!width || key === drawn.get(canvas)) return;
    drawn.set(canvas, key);
    canvas.width = width * scale;
    canvas.height = height * scale;
    const g = canvas.getContext('2d');
    g.scale(scale, scale);
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const narrow = width < 760;

    LAYERS.forEach(([color, tall, lit], layer) => {
      let x = -20;
      while (x < width + 20) {
        const w = 46 + random() * (narrow ? 40 : 76);
        const y = height - height * tall * (narrow ? 0.72 : 0.86) * (0.55 + random() * 0.6);
        g.fillStyle = color;
        g.fillRect(x, y, w, height - y);
        const roof = random();
        if (roof > 0.72) {
          g.beginPath(); g.moveTo(x, y); g.lineTo(x + w / 2, y - 26); g.lineTo(x + w, y); g.fill();
        } else if (roof > 0.5) {
          g.fillRect(x + w / 2 - 2, y - 44, 4, 44);
          g.fillRect(x + w * 0.25, y - 14, w * 0.5, 14);
        }
        for (let wy = y + 14; lit && wy < height - 8; wy += 15) {
          for (let wx = x + 9; wx < x + w - 9; wx += 12) {
            if (random() >= lit) continue;
            g.fillStyle = 'rgba(226,196,140,' + (0.12 + random() * 0.26) + ')';
            g.fillRect(wx, wy, 4, 6);
          }
        }
        x += w + (layer === 2 ? random() * 14 : 2);
      }
    });
  }
  // Спрацьовує і тоді, коли прихований екран щойно показано.
  const watch = new ResizeObserver((list) => list.forEach((x) => draw(x.target)));
  document.querySelectorAll('.lp-city').forEach((x) => watch.observe(x));
})();
