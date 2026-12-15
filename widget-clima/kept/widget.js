// Cielo vivo: solo el cielo de donde estás, por hora. Sol, nubes o lluvia, sin números.
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const draw = (d, w, h, paint) => Path({ d, width: w, height: h, ...paint });
const box = (x, y, w, h, ...kids) => ZStack({ align: "topLeading", width: w, height: h, frameAlign: "topLeading", offset: { x, y } }, kids);
const dice = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const onGrid = s => s.match(/[A-Z][^A-Z]*/g).map(c => [c[0], ...(c.slice(1).match(/[\d.]+/g) || []).map((v, i) => (c[0] === "A" && i > 2 ? +v : v / 20))]);
const CLOUD = onGrid("M5.6 15.6C3.7 15.6 2.2 14.1 2.2 12.2C2.2 10.5 3.5 9 5.2 8.8C6 6.4 7.9 4.6 10.2 4.6C12.9 4.6 15.1 6.8 15.5 9.6C16.9 9.9 17.8 11.2 17.8 12.6C17.8 14.3 16.6 15.6 15 15.6Z");
const MOON = [["M", 0.4, 0], ["C", 0.15, 0.08, 0, 0.3, 0, 0.52], ["C", 0, 0.8, 0.22, 1, 0.5, 1], ["C", 0.72, 1, 0.92, 0.86, 1, 0.62], ["C", 0.6, 0.76, 0.26, 0.42, 0.4, 0], ["Z"]];
const P = (light, dark) => ({ light, dark });
const SKIES = {
  clear: [P("#1F6AC2", "#0E3A70"), P("#6FB6EE", "#1D5A9E")], partly: [P("#2766B0", "#15335C"), P("#83B0DD", "#2A4F82")],
  cloud: [P("#4F6A88", "#243243"), P("#93A8BE", "#3A4A5D")], rain: [P("#34465E", "#19212E"), P("#677B93", "#2B394A")],
  clearNight: ["#0A1640", "#25356F"], partlyNight: ["#111B3A", "#2C3961"], cloudNight: ["#161D2E", "#323C54"], rainNight: ["#121826", "#2A3346"],
};
const SUN = "#FFD24A", MOONC = "#F3ECD2", INK = "#FFFFFF";
const kindOf = c => (c <= 1 ? "clear" : c === 2 ? "partly" : (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95 ? "rain" : "cloud");
const WORDS = { clear: ["Despejado", "Noche despejada"], partly: ["Algo nublado", "Algo nublado"], cloud: ["Nublado", "Nublado"], rain: ["Lluvia", "Lluvia"] };
const ICONS = { clear: ["sun", "moon"], partly: ["cloud-sun", "cloud"], cloud: ["cloud", "cloud"], rain: ["cloud-rain", "cloud-rain"] };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// El cielo de este momento: tipo, día o noche, y dónde va el sol o la luna en su arco (0 a 1).
const skyNow = ctx => {
  const w = ctx.state.w, now = ctx.now, D = 864e5;
  if (!w) return { kind: "clear", day: true, k: 0.35, ready: false };
  const at = w.hours.filter(h => h.at <= now).pop() ?? w.hours[0], kind = kindOf(at.code);
  const i = w.rise.findIndex((r, j) => r <= now && now < w.set[j]);
  if (i >= 0) return { kind, day: true, k: (now - w.rise[i]) / (w.set[i] - w.rise[i]), ready: true };
  const prev = w.set.filter(s => s <= now).pop() ?? w.rise[0] - (D - (w.set[0] - w.rise[0])), next = w.rise.find(r => r > now) ?? prev + D - (w.set[0] - w.rise[0]);
  return { kind, day: false, k: clamp((now - prev) / (next - prev), 0, 1), ready: true };
};
const wordOf = s => (s.ready ? WORDS[s.kind][s.day ? 0 : 1] : "Buscando tu cielo");
const iconOf = s => ICONS[s.kind][s.day ? 0 : 1];

widget = {
  layout: 2,
  initialState: { w: null },
  refreshMinutes: 30,
  async load(ctx) {
    let here;
    try { here = await location.current({ maxAge: 600 }); } catch (e) { if (!ctx.state.w) throw e; ctx.state.w = null; return; }
    const r = await fetch("https://api.open-meteo.com/v1/forecast?latitude=" + here.latitude.toFixed(2) + "&longitude=" + here.longitude.toFixed(2) + "&hourly=weather_code&daily=sunrise,sunset&forecast_days=2&timezone=auto&timeformat=unixtime");
    if (!r.ok) throw new Error("HTTP " + r.status + " for forecast: " + (await r.text()).slice(0, 200));
    const d = await r.json();
    ctx.state.w = { hours: d.hourly.time.map((t, i) => ({ at: t * 1000, code: d.hourly.weather_code[i] ?? 3 })), rise: d.daily.sunrise.map(t => t * 1000), set: d.daily.sunset.map(t => t * 1000) };
  },
  actions: { async refresh(ctx) { await widget.load(ctx); } },
  leftOut: { small: ["refresh"] },
  // Cada media hora el sol avanza, las nubes se corren y la lluvia cambia.
  timeline(ctx) { const next = Math.ceil((ctx.now + 1000) / 1800000) * 1800000; return Array.from({ length: 6 }, (_, i) => ({ at: next + i * 1800000, state: {} })); },
  render(ctx) {
    const W = ctx.width, H = ctx.height, S = Math.min(W, H), s = skyNow(ctx), slot = Math.floor(ctx.now / 1800000), M = 10;
    const key = s.day ? s.kind : s.kind + "Night", [top, bottom] = SKIES[key], drift = Math.sin(slot * 1.3) * S * 0.05;
    const anim = { curve: "smooth", duration: 1.5, value: slot };
    const cloud = (cx, cy, size, fill, id) => {   // the cloud's shape fills x 0.11 to 0.89 and y 0.23 to 0.78 of its box
      const x = clamp(cx - size / 2, M - 0.11 * size, W - M - 0.89 * size), y = clamp(cy - size / 2, M - 0.23 * size, H - M - 0.78 * size);
      return box(x, y, size, size, draw(CLOUD, size, size, { fill, id, animation: anim }));
    };
    const layers = []; let front = null;
    // Stars at night when the sky is open.
    if (!s.day && (s.kind === "clear" || s.kind === "partly")) { const r = dice(7); for (let i = 0; i < 7; i++) { const x = 16 + r() * (W - 32), y = 16 + r() * (H * 0.55 - 16), on = (i + slot) % 3 !== 0; layers.push(box(x, y, 3, 3, Circle({ fill: "#FFFFFF", opacity: on ? 0.85 : 0.35, animation: anim }))); } }
    // The sun or the moon rides its arc through the day or the night.
    if (!s.ready) { const d = S * 0.26; layers.push(box(W - M - 8 - d, M + 8, d, d, Circle({ fill: SUN, id: "sun" }))); }
    else if (s.kind === "clear" || s.kind === "partly") {
      const d = S * (s.kind === "clear" ? 0.4 : 0.34), R = s.day ? d * 0.8 : d / 2;
      const cx = clamp(W * 0.18 + s.k * W * 0.64, R + M, W - R - M), cy = clamp(H * 0.66 - Math.sin(Math.PI * s.k) * H * 0.4, R + M, H - R - M);
      if (s.day) {
        const rays = Array.from({ length: 8 }, (_, i) => { const a = (i * Math.PI) / 4, c = Math.cos(a), n = Math.sin(a); return [["M", 0.5 + c * 0.34, 0.5 + n * 0.34], ["L", 0.5 + c * 0.48, 0.5 + n * 0.48]]; }).flat();
        layers.push(box(cx - R, cy - R, R * 2, R * 2, draw(rays, R * 2, R * 2, { stroke: SUN, lineWidth: Math.max(3, d * 0.07), lineCap: "round", rotation: (slot % 4) * 11.25, animation: anim })));
        layers.push(box(cx - d / 2, cy - d / 2, d, d, Circle({ fill: SUN, id: "sun", animation: anim })));
      } else layers.push(box(cx - d / 2, cy - d / 2, d, d, draw(MOON, d, d, { fill: MOONC, id: "moon", animation: anim })));
      if (s.kind === "partly") front = [cloud(W * 0.3 - drift, Math.max(cy + d * 0.9, H * 0.62), S * 0.42, s.day ? "#D5DEE9" : "#5C6680", "c2"), cloud(cx + d * 0.45 + drift, cy + d * 0.3, S * 0.6, s.day ? "#FFFFFF" : "#8C97AE", "c1")];
    }
    layers.push(box(0, 0, W, H, draw([["M", 0, 1], ["L", 0, 0.84], ["Q", 0.25, 0.72, 0.52, 0.83], ["Q", 0.78, 0.93, 1, 0.79], ["L", 1, 1], ["Z"]], W, H, { fill: "#00002830" })), box(0, 0, W, H, draw([["M", 0, 1], ["L", 0, 0.91], ["Q", 0.38, 0.82, 0.7, 0.92], ["Q", 0.86, 0.97, 1, 0.9], ["L", 1, 1], ["Z"]], W, H, { fill: "#00002840" })), front);
    if (s.kind === "cloud") {
      const far = s.day ? "#D5DEE9" : "#5C6680", near = s.day ? "#FFFFFF" : "#8C97AE";
      layers.push(cloud(W * 0.28 - drift, H * 0.4, S * 0.5, far, "c2"), cloud(W * 0.74 + drift * 0.6, H * 0.36, S * 0.44, far, "c3"), cloud(W * 0.5 + drift, H * 0.58, S * 0.78, near, "c1"));
    }
    if (s.kind === "rain") {
      const size = S * 0.7, low = Math.min(H * 0.34 + size * 0.28, H * 0.62), r = dice(slot % 1000 + 11), n = clamp(Math.round((W * H) / 2000), 10, 36), L = Math.max(10, S * 0.09);
      const drops = [];
      const cols = clamp(Math.round((W - 36) / 26), 5, 24), rows = clamp(Math.round((H - low) / 46), 2, 4), span = Math.max(8, H - low - L - 20);
      for (let c = 0; c < cols; c++) for (let k = 0; k < rows; k++) { const x = 22 + (c + 0.5) * (W - 44) / cols + (r() - 0.5) * 8, y = low + ((k + (c % 2) * 0.5 + r() * 0.35) / (rows + 0.5)) * span; drops.push(["M", x / W, y / H], ["L", (x - L * 0.2) / W, (y + L) / H]); }
      layers.push(box(0, 0, W, H, draw(drops, W, H, { stroke: "#CFE4FF", lineWidth: 3.5, lineCap: "round", opacity: 0.8, animation: anim })));
      layers.push(cloud(W * 0.3 - drift, H * 0.3, S * 0.48, s.day ? "#B9C6D6" : "#4E5872", "c2"), cloud(W * 0.56 + drift, H * 0.36, size, s.day ? "#E4EAF1" : "#77819A", "c1"));
    }
    if (!s.ready) layers.push(box(20, H - 70, W - 40, 50, Text(ctx.loadError ? "Sin cielo todavía" : "Buscando tu cielo", { font: 20, weight: "semibold", color: INK, lineLimit: 2, frameAlign: "bottomLeading", maxWidth: "infinity", maxHeight: "infinity" })));
    if (ctx.family !== "small" && s.ready) layers.push(box(W - 48, 16, 32, 32, Button({ action: "refresh", style: "plain" }, Icon("arrow-clockwise", { font: 17, color: "#FFFFFFD0", label: "Actualizar", width: 32, height: 32 }))));
    return ZStack({ align: "topLeading", ...FULL, frameAlign: "topLeading", fullBleed: true, padding: 0, design: "rounded", color: INK, tint: SUN, containerBackground: { linear: [top, top] } },
      ZStack({ align: "topLeading", ...FULL, frameAlign: "topLeading", label: wordOf(s) }, layers));
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => { const s = skyNow(ctx); return Icon(s.ready ? iconOf(s) : "cloud-sun", { font: 28, style: "fill", label: wordOf(s), ...FULL }); },
    rectangular: ctx => { const s = skyNow(ctx); return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" },
      HStack({ spacing: 4 }, Icon(s.ready ? iconOf(s) : "cloud-sun", { font: 14, style: "fill" }), Text("Cielo", { font: 15, weight: "semibold" })),
      Text(wordOf(s), { font: 15, lineLimit: 1, minScale: 0.6 })); },
    inline: ctx => Text(wordOf(skyNow(ctx)), { lineLimit: 1 }),
  },
};
