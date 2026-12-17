// Takes the card pictures from each club's live site. Run: node tools/shots.js [slug ...]  (uses frameforge's puppeteer)
const puppeteer = require('C:/Users/micah/frameforge/node_modules/puppeteer');
const fs = require('fs');
const sites = JSON.parse(fs.readFileSync(__dirname + '/sites.json', 'utf8'));
const only = process.argv.slice(2);
(async()=>{ const b=await puppeteer.launch({headless:'new'});
  for(const [k,u] of Object.entries(sites)){ const out=`${__dirname}/../img/${k}-card.jpg`;
    if(only.length ? !only.includes(k) : fs.existsSync(out)) continue;
    const p=await b.newPage(); await p.setViewport({width:1280,height:800,deviceScaleFactor:1});
    await p.emulateMediaFeatures([{name:'prefers-color-scheme',value:'light'}]);
    try{ await p.goto(u,{waitUntil:'networkidle2',timeout:60000}); await new Promise(r=>setTimeout(r,2500));
      await p.screenshot({path:out,type:'jpeg',quality:82}); console.log(k,'ok'); }catch(e){ console.log(k,'FAILED',e.message); }
    await p.close(); }
  await b.close(); })();
