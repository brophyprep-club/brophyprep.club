// Saves logo candidates from each club site into tools/cand/ (pick by eye). Run: node tools/logos.js [slug ...]
const puppeteer = require('C:/Users/micah/frameforge/node_modules/puppeteer');
const fs = require('fs');
const sites = JSON.parse(fs.readFileSync(__dirname + '/sites.json', 'utf8'));
const only = process.argv.slice(2);
(async()=>{ const b=await puppeteer.launch({headless:'new'});
  for(const [k,u] of Object.entries(sites)){ if(only.length && !only.includes(k)) continue;
    const p=await b.newPage(); await p.setViewport({width:1280,height:900,deviceScaleFactor:2});
    try{ await p.goto(u,{waitUntil:'networkidle2',timeout:60000}); await new Promise(r=>setTimeout(r,2000));
      const picks=await p.evaluate(()=>{ const out=[]; const els=[...document.querySelectorAll('img,svg,[style*="background-image"]')];
        for(const e of els){ const r=e.getBoundingClientRect(); if(r.top>900||r.width<28||r.height<28||r.width>700) continue;
          const ar=r.width/r.height; if(ar<0.5||ar>2.6) continue; out.push({x:r.x,y:r.y,w:r.width,h:r.height,top:r.top<90}); }
        out.sort((a,b)=>(b.top-a.top)|| (b.w*b.h-a.w*a.h)); return out.slice(0,4); });
      let i=0; for(const c of picks){ await p.screenshot({path:`${__dirname}/cand/${k}-${i++}.png`,clip:{x:c.x,y:c.y,width:c.w,height:c.h}}); }
      const ico=await p.evaluate(()=>{const l=[...document.querySelectorAll('link[rel*="icon"]')].pop(); return l?l.href:null});
      console.log(k,picks.length,'candidates; icon',ico);
    }catch(e){ console.log(k,'FAILED',e.message); }
    await p.close(); }
  await b.close(); })();
