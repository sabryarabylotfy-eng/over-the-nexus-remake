// Does the interaction work once the player is standing next to a townsperson?
//
// The walking check (checkreach.py) answers whether the player can get there; this answers
// whether the townsperson responds when he does. It puts him on a walkable cell beside each
// townsperson and presses E, which is the same key a player presses - so it tests the
// trigger, the dialogue and the line data without covering any distance, and without caring
// how slowly the map renders.
//
// Needs puppeteer-core and a server on 8801:
//   python3 -m http.server 8801 --directory app/public &
//   node tools/map/checktalk.js dae04,und02
//
// Escape closes a line. E on the last line of a townsperson who offers a duel starts the
// duel and leaves the map, which is why this never presses E twice.
const puppeteer = require('/tmp/pptr/node_modules/puppeteer-core');
const fs = require('fs');
const DIR = require('path').join(__dirname, '..', '..', 'app', 'public', 'map') + '/';
const MAPS = process.argv[2].split(',');
function cellOf(w, x, z) {
  const [x0,z0]=w.min,[x1,z1]=w.max,n=w.n;
  return {c: Math.floor((x-x0)/(x1-x0)*n), r: Math.floor((z-z0)/(z1-z0)*n)};
}
function centre(w, c, r) {
  const [x0,z0]=w.min,[x1,z1]=w.max;
  return {x: x0+(c+0.5)*(x1-x0)/w.n, z: z0+(r+0.5)*(z1-z0)/w.n};
}
(async () => {
  const b = await puppeteer.launch({executablePath:'/usr/bin/google-chrome', headless:'new',
    args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  for (const m of MAPS) {
    const w = JSON.parse(fs.readFileSync(DIR+m+'-walk.json','utf8'));
    const doc = JSON.parse(fs.readFileSync(DIR+m+'-npcs.json','utf8'));
    const p = await b.newPage();
    await p.setViewport({width:900,height:600});
    await p.goto('http://127.0.0.1:8801/map.html?map='+m, {waitUntil:'load', timeout:60000});
    await p.waitForFunction('window.__ready && window.__ready()', {timeout:40000});
    await new Promise(r=>setTimeout(r,900));
    console.log('== '+m);
    for (let i = 0; i < (doc.npcs||[]).length; i++) {
      const npc = doc.npcs[i];
      const {c,r} = cellOf(w, npc.x, npc.z);
      let spot = null, bestD = 1e9;
      for (let dr=-1; dr<=1; dr++) for (let dc=-1; dc<=1; dc++) {
        const rr=r+dr, cc=c+dc;
        if (rr<0||cc<0||rr>=w.n||cc>=w.n) continue;
        if (!w.walk[rr][cc]) continue;
        const q = centre(w, cc, rr);
        const d = Math.hypot(q.x-npc.x, q.z-npc.z);
        if (d < bestD) { bestD = d; spot = q; }
      }
      if (!spot) { console.log('   '+i+' ('+npc.model+') no adjacent walkable cell'); continue; }
      await p.evaluate((x,z) => window.__place(x,z), spot.x, spot.z);
      await new Promise(r2=>setTimeout(r2,250));
      await p.keyboard.press('e');
      await new Promise(r2=>setTimeout(r2,700));
      const t = await p.evaluate(() => window.__talk());
      console.log('   '+i+' ('+npc.model+') cell '+(bestD.toFixed(1))+'u away -> '+(t?('TALK '+JSON.stringify(t.text.replace(/\s+/g,' '))):'no dialogue'));
      if (i === 0) await p.screenshot({path:'/downloads/adj-'+m+'.png'});
      await p.keyboard.press('Escape');
      await new Promise(r2=>setTimeout(r2,300));
    }
    await p.close();
  }
  await b.close();
})();
