import { useEffect, useRef } from 'react';

/** Original procedural sphere, with depth-aware signals and elliptical light trails. */
export function NeuralField({ animated = true, className = '', variant = 'ambient' }: {
  animated?: boolean; className?: string; variant?: 'hero' | 'ambient' | 'background';
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    let frame = 0, width = 0, height = 0, visible = true, elapsed = 0, last = 0;
    let pointerX = 0, pointerY = 0, targetX = 0, targetY = 0;
    const points = Array.from({ length: 340 }, (_, index) => {
      const y = 1 - index / 339 * 2, radius = Math.sqrt(1 - y * y);
      const phi = index * Math.PI * (3 - Math.sqrt(5));
      return { x: Math.cos(phi) * radius, y, z: Math.sin(phi) * radius };
    });
    const sparks = Array.from({ length: 72 }, (_, index) => ({
      x: (index * .75487766 + .09) % 1,
      y: (index * .56984029 + .17) % 1,
      size: 1.4 + index % 5 * .5,
      speed: 14 + index % 6 * 4,
    }));
    const edges: [number, number][] = [];
    for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
      const a = points[i], b = points[j];
      if (Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < .245) edges.push([i, j]);
    }
    function draw() {
      if (!context || !width || !height) return;
      context.clearRect(0, 0, width, height);
      const background = variant === 'background';
      const centerX = width * (background ? .30 : .51) + pointerX * 10;
      const centerY = height * (background ? .52 : .50) + pointerY * 8;
      const radius = background ? Math.min(width * .47, height * .52) : Math.min(width * .35, height * .35);
      const strength = variant === 'ambient' ? .65 : 1;
      const pointScale = background ? Math.min(1.6, Math.max(1, radius / 360)) : 1;
      const glow = context.createRadialGradient(centerX, centerY, radius * .05, centerX, centerY, radius * 1.7);
      glow.addColorStop(0, `rgba(205,219,237,${.075 + Math.sin(elapsed * .6) * .015})`);
      glow.addColorStop(.55, 'rgba(205,219,237,.035)'); glow.addColorStop(1, 'rgba(205,219,237,0)');
      context.fillStyle = glow; context.fillRect(0, 0, width, height);

      if (background) {
        const count = width < 700 ? 28 : sparks.length;
        for (let index = 0; index < count; index++) {
          const spark = sparks[index];
          const x = spark.x * width * .77 + Math.sin(elapsed * .2 + index) * 22;
          const y = (spark.y * height + elapsed * spark.speed) % height;
          const fade = Math.min(1, y / 60, (height - y) / 60);
          const alpha = (.42 + spark.size * .12) * (.85 + Math.sin(elapsed * .6 + index) * .15) * fade;
          const tail = 10 + spark.size * 5;
          const light = context.createLinearGradient(x - 4, y - tail, x, y);
          light.addColorStop(0, 'rgba(231,241,255,0)');
          light.addColorStop(1, `rgba(231,241,255,${alpha * .55})`);
          context.strokeStyle = light; context.lineWidth = 1;
          context.beginPath(); context.moveTo(x - 4, y - tail); context.lineTo(x, y); context.stroke();
          context.fillStyle = `rgba(219,234,255,${alpha * .1})`;
          context.beginPath(); context.arc(x, y, spark.size * 3, 0, Math.PI * 2); context.fill();
          context.fillStyle = `rgba(248,251,255,${alpha})`;
          context.beginPath(); context.arc(x, y, spark.size, 0, Math.PI * 2); context.fill();
        }
      }

      if (variant !== 'ambient') {
        for (let index = 0; index < (width < 600 ? 18 : 42); index++) {
          const x = ((index * .6180339 + .11) % 1) * width;
          const y = ((index * .381966 + elapsed * .002 + .13) % 1) * height;
          context.fillStyle = `rgba(213,224,240,${.12 + Math.sin(index + elapsed * .3) * .07})`;
          context.beginPath(); context.arc(x, y, index % 7 === 0 ? 1.3 : .65, 0, Math.PI * 2); context.fill();
        }
      }
      const rotate = .35 + elapsed * (variant === 'ambient' ? .06 : .12) + pointerX * .26;
      const tilt = -.25 + pointerY * .2;
      const projected = points.map(point => {
        const x = point.x * Math.cos(rotate) - point.z * Math.sin(rotate);
        const z = point.x * Math.sin(rotate) + point.z * Math.cos(rotate);
        const y = point.y * Math.cos(tilt) - z * Math.sin(tilt);
        const depth = point.y * Math.sin(tilt) + z * Math.cos(tilt);
        const scale = 2.8 / (2.8 - depth * .4);
        return { x: centerX + x * radius * scale, y: centerY + y * radius * scale, z: depth };
      });
      context.lineWidth = background ? .85 : .6;
      for (const [a, b] of edges) {
        const start = projected[a], end = projected[b];
        const depth = (start.z + end.z + 2) / 4;
        context.strokeStyle = `rgba(226,235,247,${background ? .06 + depth * .26 : .07 + depth * .32})`;
        context.beginPath(); context.moveTo(start.x, start.y); context.lineTo(end.x, end.y); context.stroke();
      }
      const signals = background ? width < 700 ? 28 : 72 : width < 600 ? 18 : 36;
      for (let index = 0; index < signals; index++) {
        const [a, b] = edges[(index * 29 + 17) % edges.length];
        const start = projected[a], end = projected[b];
        if (start.z + end.z < -.4) continue;
        const progress = (elapsed * .38 + index * .173) % 1;
        const tail = Math.max(0, progress - (background ? .46 : .3));
        const x = start.x + (end.x - start.x) * progress, y = start.y + (end.y - start.y) * progress;
        const opacity = Math.sin(progress * Math.PI) * (background ? .98 : .8) * strength;
        const trail = context.createLinearGradient(start.x, start.y, end.x, end.y);
        trail.addColorStop(0, 'rgba(237,243,255,0)'); trail.addColorStop(1, `rgba(237,243,255,${opacity})`);
        context.strokeStyle = trail; context.lineWidth = background ? 2.8 : 1.5;
        context.beginPath(); context.moveTo(start.x + (end.x - start.x) * tail, start.y + (end.y - start.y) * tail);
        context.lineTo(x, y); context.stroke();
        if (background) {
          context.fillStyle = `rgba(221,236,255,${opacity * .16})`;
          context.beginPath(); context.arc(x, y, 9 * pointScale, 0, Math.PI * 2); context.fill();
        }
        context.fillStyle = `rgba(246,249,255,${opacity})`;
        context.beginPath(); context.arc(x, y, (background ? 3 : 1.8) * pointScale, 0, Math.PI * 2); context.fill();
      }
      for (let index = 0; index < projected.length; index++) {
        const point = projected[index];
        const brightness = background ? .3 + (point.z + 1) / 2 * .66 : .18 + (point.z + 1) / 2 * .68;
        const size = background ? index % 31 === 0 ? 3.5 : 1.25 : index % 31 === 0 ? 2.5 : .85;
        if (background && index % 17 === 0 && point.z > 0) {
          const haloSize = 14 * pointScale;
          const halo = context.createRadialGradient(point.x, point.y, 0, point.x, point.y, haloSize);
          halo.addColorStop(0, 'rgba(226,240,255,.45)'); halo.addColorStop(1, 'rgba(226,240,255,0)');
          context.fillStyle = halo; context.fillRect(point.x - haloSize, point.y - haloSize, haloSize * 2, haloSize * 2);
        }
        context.fillStyle = `rgba(240,244,249,${brightness})`;
        context.beginPath(); context.arc(point.x, point.y, size * pointScale, 0, Math.PI * 2); context.fill();
        if (index % 31 === 0 && point.z > .3) {
          context.strokeStyle = 'rgba(240,244,249,.15)'; context.lineWidth = .6;
          context.beginPath(); context.arc(point.x, point.y, 8 + Math.sin(elapsed + index) * 2 * strength, 0, Math.PI * 2); context.stroke();
        }
      }
      const scanY = Math.sin(elapsed * .4) * radius * .92;
      context.strokeStyle = `rgba(230,240,255,${.16 * strength})`; context.lineWidth = .8;
      context.beginPath(); context.ellipse(centerX, centerY + scanY, Math.sqrt(radius ** 2 - scanY ** 2), radius * .12, 0, 0, Math.PI * 2); context.stroke();
      for (let ring = 0; ring < 3; ring++) {
        context.save(); context.translate(centerX, centerY); context.rotate(-.52 + ring * .48);
        const rx = radius * (1.20 + ring * .1), ry = radius * (.25 + ring * .03);
        context.strokeStyle = `rgba(223,231,244,${.15 - ring * .025})`; context.lineWidth = .65;
        context.beginPath(); context.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); context.stroke();
        for (let satellite = 0; satellite < 2; satellite++) {
          const position = elapsed * (.38 + ring * .08) + ring * 1.7 + satellite * Math.PI;
          context.strokeStyle = `rgba(238,246,255,${(background ? .68 : .4) * strength})`; context.lineWidth = background ? 2.3 : 1.4;
          context.beginPath(); context.ellipse(0, 0, rx, ry, 0, position - (background ? .45 : .26), position); context.stroke();
          const x = Math.cos(position) * rx, y = Math.sin(position) * ry;
          const glowRadius = (background ? 18 : 11) * pointScale;
          const light = context.createRadialGradient(x, y, 0, x, y, glowRadius);
          light.addColorStop(0, `rgba(239,247,255,${(background ? .75 : .4) * strength})`); light.addColorStop(1, 'rgba(239,247,255,0)');
          context.fillStyle = light; context.fillRect(x - glowRadius, y - glowRadius, glowRadius * 2, glowRadius * 2);
          context.fillStyle = '#e9f0fa'; context.beginPath(); context.arc(x, y, (background ? 3.1 : 1.8) * pointScale, 0, Math.PI * 2); context.fill();
        }
        context.restore();
      }
      context.strokeStyle = 'rgba(222,230,241,.06)'; context.lineWidth = .6;
      for (let line = 0; line < 5; line++) {
        const y = centerY + radius * 1.5 + line * 16;
        context.beginPath(); context.moveTo(centerX - radius * 1.3 - line * 15, y); context.lineTo(centerX + radius * 1.3 + line * 15, y); context.stroke();
      }
    }
    function resize() {
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect(); width = rect.width; height = rect.height;
      const dpr = Math.min(window.devicePixelRatio || 1, variant === 'background' ? 1.25 : width < 600 ? 1.35 : 1.6);
      canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
      context!.setTransform(dpr, 0, 0, dpr, 0, 0); draw();
    }
    function tick(time: number) {
      frame = 0;
      if (!animated || !visible || document.hidden) return;
      const interval = width < 600 ? 1000 / 24 : 1000 / 30;
      if (!last || time - last >= interval) {
        elapsed += last ? Math.min((time - last) / 1000, .08) : 0;
        pointerX += (targetX - pointerX) * .12; pointerY += (targetY - pointerY) * .12;
        last = time; draw();
      }
      frame = requestAnimationFrame(tick);
    }
    function resume() {
      if (!canvas) return;
      cancelAnimationFrame(frame); last = 0;
      const running = animated && visible && !document.hidden;
      canvas.dataset.renderState = !animated ? 'static' : running ? 'running' : 'suspended';
      if (running) frame = requestAnimationFrame(tick);
    }
    const observer = new ResizeObserver(resize); observer.observe(canvas); resize();
    const intersection = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; resume(); }); intersection.observe(canvas);
    const move = (event: PointerEvent) => {
      if (!animated || !canvas || event.pointerType === 'touch') return;
      const rect = canvas.getBoundingClientRect();
      targetX = (event.clientX - rect.left) / rect.width - .5; targetY = (event.clientY - rect.top) / rect.height - .5;
    };
    const leave = () => { targetX = 0; targetY = 0; };
    canvas.addEventListener('pointermove', move, { passive: true }); canvas.addEventListener('pointerleave', leave);
    document.addEventListener('visibilitychange', resume); resume();
    return () => {
      cancelAnimationFrame(frame); observer.disconnect(); intersection.disconnect();
      canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerleave', leave);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [animated, variant]);
  return <canvas ref={ref} className={`neural-field ${className}`} aria-hidden="true" data-motion={animated ? 'animated' : 'static'} />;
}
