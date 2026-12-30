/**
 * Records every animation of characters.html as plain keyframes, so the exported models carry them.
 * usage: node tools/bake-clips.cjs <characters.html address> <output folder>   (needs Playwright)
 */
const fs = require('node:fs');
const { chromium } = require('playwright');

/** Runs in the page: the clips of one exhibit as { name, tracks: [{ bone, path, times, values }] }. */
function bake(e) {
  const round = (a) => Array.from(a, (v) => Math.round(v * 1e5) / 1e5);
  const title = (n) => n[0].toUpperCase() + n.slice(1);
  if (e.mixer) {
    const rate = e.mixer.timeScale;
    const plain = (clip) => clip.tracks.map((t) => { const [bone, path] = t.name.split('.'); return { bone, path, times: round(Array.from(t.times, (x) => x / rate)), values: round(t.values) }; });
    const idle = plain(e.actions.idle.getClip());
    return Object.entries(e.actions).map(([name, action]) => {
      const tracks = plain(action.getClip());
      const end = Math.max(...tracks.map((t) => t.times.at(-1)));
      // Swings only move the arms; the rest of the body holds the first moment of the idle stance.
      for (const t of idle) if (!tracks.some((o) => o.bone === t.bone && o.path === t.path)) {
        const size = t.path === 'position' ? 3 : 4;
        const first = t.values.slice(0, size);
        tracks.push({ bone: t.bone, path: t.path, times: [0, end], values: [...first, ...first] });
      }
      return { name: title(name), tracks };
    });
  }
  const STEP = 1 / 30;
  const pace = e.entry.pace ?? 1;
  const period = { idle: 6, walk: (e.steed.spec.scale * 0.92) / 2.2 / pace, run: (e.steed.spec.scale * 1.95) / 11 / pace, fly: (Math.PI * 2) / (5.2 - 1.4 * (14 / 24)) / pace };
  return e.moves.map(([m]) => m).filter((m) => m in period).map((move) => {
    e.play(move);
    for (let i = 0; i < 120; i++) e.update(STEP);
    const n = Math.max(12, Math.round(period[move] / STEP));
    const dt = period[move] / n;
    const fade = Math.max(3, Math.round(n * 0.25));
    const shots = [];
    for (let i = 0; i <= n + fade; i++) { shots.push(e.bones.map((b) => ({ q: b.quaternion.clone(), p: b.position.clone() }))); e.update(dt); }
    // The gait repeats but breath and tail drift, so the start is eased out of what follows the end.
    for (let i = 0; i <= fade; i++) shots[i].forEach((s, k) => { const next = shots[n + i][k]; s.q.copy(next.q.clone().slerp(s.q, i / fade)); s.p.copy(next.p.clone().lerp(s.p, i / fade)); });
    shots[n] = shots[0];
    const times = round(Array.from({ length: n + 1 }, (_, i) => i * dt));
    const tracks = e.bones.flatMap((b, k) => {
      const list = shots.slice(0, n + 1).map((s) => s[k]);
      const out = [{ bone: b.name, path: 'quaternion', times, values: round(list.flatMap((s) => s.q.toArray())) }];
      if (list.some((s) => s.p.distanceTo(list[0].p) > 1e-5)) out.push({ bone: b.name, path: 'position', times, values: round(list.flatMap((s) => s.p.toArray())) });
      return out;
    });
    return { name: title(move), tracks };
  });
}

(async () => {
  const [address, folder] = process.argv.slice(2);
  fs.mkdirSync(folder, { recursive: true });
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  await Promise.all(['heroes', 'npc', 'mounts', 'guardians', 'creatures'].map(async (tab) => {
    const page = await browser.newPage({ viewport: { width: 200, height: 200 } });
    page.on('pageerror', (e) => { throw e; });
    await page.goto(`${address}?tab=${tab}#debug`);
    await page.waitForFunction(() => window.gallery?.exhibits.length && window.gallery.exhibits.every(Boolean), null, { timeout: 60000 });
    const all = await page.evaluate(`(() => { const bake = ${bake}; const live = gallery.exhibits.splice(0); return live.filter((e) => e.entry.steed !== 'horse').map((e) => [e.entry.file.split('/').pop().replace('.glb', ''), bake(e)]); })()`);
    for (const [name, clips] of all) fs.writeFileSync(`${folder}/${tab}.${name}.json`, JSON.stringify(clips));
    console.log(tab, all.map(([n, c]) => `${n}:${c.length}`).join(' '));
  }));
  await browser.close();
})();
