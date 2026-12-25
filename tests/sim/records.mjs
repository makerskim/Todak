// 기록 모의실험: 누르기·수정·삭제·취소·시리를 섞어 겹친 수면·수유, 덜 된 취소, 휴대폰과 시트의 차이를 찾음. node tests/sim/records.mjs [밀리초] [씨앗]
import { chromium } from '../e2e/pw.mjs';
import { startServer } from '../e2e/server.mjs';
import { api, setupFamily, seedBabies, serverRecs, openPhone } from '../e2e/helpers.mjs';
const MIN=60e3, FEEDS=['분유','모유','유축수유'], T0=Date.parse('2026-12-20T03:12+09:00'), LIMIT=+process.argv[2]||50e3;
const hm=(t)=>t==null?'진행중':new Date(t+9*36e5).toISOString().slice(5,19).replace('T',' ');
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const b=await chromium.launch(); const found=new Map(); let ops=0, checks=0, undos=0; const kinds={}, crashed=[];
async function worker(seed){
  let x=seed*7919+13; const rnd=(n)=>(x=(x*1103515245+12345)%2147483648,Math.floor(x/65536)%n);
  const srv=await startServer(); const fam=await setupFamily(srv);
  srv.google.setNow(T0);
  const babies=await seedBabies(srv,fam.k,[{name:'김시영',birth:Date.UTC(2026,10,21)},{name:'김하준',birth:Date.UTC(2026,10,21)}]);
  await api(srv,'settings.save',{k:fam.k,settings:{autoSleep:true}});
  const {siriKey}=await api(srv,'siri.key',{k:fam.k});
  const {page,errors}=await openPhone(b,srv,{k:fam.k,clock:T0});
  page.setDefaultTimeout(4000);
  const sync=async()=>{ srv.google.setNow(await page.evaluate(()=>Date.now())); };
  const flush=async()=>{ for(let i=0;i<40;i++){ await sync(); const n=await page.evaluate(async()=>{const s=await import('/js/sync.js');await s.flushNow();return JSON.parse(localStorage.getItem('bl.outbox')||'[]').length}).catch(()=>0); if(!n)break; await sleep(50);} await page.evaluate(async()=>{await (await import('/js/sync.js')).pull()}); };
  const loc=()=>page.evaluate(async()=>(await import('/js/store.js')).state.records.size?[...(await import('/js/store.js')).state.records.values()].filter(r=>!r.deleted).map(r=>({...r})):[]);
  const norm=(rs)=>JSON.stringify(rs.map(r=>[r.id,r.babyId,r.item,Math.floor(r.start/1000),r.end==null?null:Math.floor(r.end/1000),r.ml??null]).sort());
  const show=(rs,id)=>rs.filter(r=>r.babyId===id&&(r.item==='수면'||FEEDS.includes(r.item))).sort((p,q)=>p.start-q.start).slice(-7).map(r=>`${r.item} ${hm(r.start)}~${hm(r.end)}${/시리/.test(r.by)?'(시리)':''}`);
  const trace=[]; const note=(k,d)=>{ if(!found.has(k)) found.set(k,{n:0,ex:[]}); const f=found.get(k); f.n++; if(f.ex.length<3) f.ex.push({seed,trace:trace.slice(-5),...d}); };
  const seen=new Set();
  const verify=(rs,now,act)=>{ checks++; for(const y of babies){ const m=rs.filter(r=>r.babyId===y.id), z=m.filter(r=>r.item==='수면'), f=m.filter(r=>FEEDS.includes(r.item)); const hi=(r)=>r.end??now+1;
    const bad=(k,...r)=>{const key=k+r.map(q=>q.id).join(); if(seen.has(key))return; seen.add(key); note(k,{baby:y.name,act,recs:show(rs,y.id)});};
    for(const it of ['수면',...FEEDS]){const o=m.filter(r=>r.item===it&&r.end==null); if(o.length>1) bad('진행 중 둘: '+it,...o);}
    if(m.filter(r=>r.end==null&&(r.item==='수면'||FEEDS.includes(r.item))).length>1) bad('수면·수유 함께 진행 중',...m.filter(r=>r.end==null&&(r.item==='수면'||FEEDS.includes(r.item))));
    for(let i=0;i<z.length;i++)for(let j=i+1;j<z.length;j++) if(Math.min(hi(z[i]),hi(z[j]))-Math.max(z[i].start,z[j].start)>=MIN) bad('수면끼리 겹침',z[i],z[j]);
    for(const p of z)for(const q of f) if(Math.min(hi(p),hi(q))-Math.max(p.start,q.start)>=MIN) bad(p.start>=q.start&&hi(p)<=hi(q)?'수유 안에 든 수면':'수면·수유 겹침',p,q);
    for(let i=0;i<f.length;i++)for(let j=i+1;j<f.length;j++) if(Math.min(hi(f[i]),hi(f[j]))-Math.max(f[i].start,f[j].start)>=MIN) bad('수유끼리 겹침',f[i],f[j]);
    for(const r of m){ if(r.end!=null&&r.end<r.start) bad('끝이 시작보다 앞',r); if(r.start>now+1000||r.end>now+1000) bad('미래 시각',r); if(r.item==='수면'&&r.end!=null&&r.end-r.start<MIN) bad('1분 안 되는 수면',r); }
  }};
  const T=Date.now();
  while(Date.now()-T<LIMIT){
    const y=rnd(2), nm=babies[y].name, id=babies[y].id, card=page.locator('.baby').nth(y), roll=rnd(100); let act='';
    await page.clock.fastForward((1+rnd(70))*MIN); await sync();
    await flush();
    const before=await loc(); let undoable=true;
    const live=before.filter(r=>r.babyId===id&&r.end==null);
    const tap=(n)=>card.locator('.acts8').getByRole('button',{name:n,exact:true}).click();
    const saveIf=async()=>{const s=page.locator('.sheet:not(.closing)').last(); await s.getByRole('button',{name:'저장',exact:true}).click();};
    try{
      if(roll<30){ const it=['분유','분유','모유','수면'][rnd(4)]; act=`${nm} ${it} 누름`; const on=live.find(r=>r.item===it); const milk=live.find(r=>r.item==='분유'); await tap(it); if(rnd(3)===0&&!(milk)){ act+=' 두 번'; await tap(it);} if(milk) await saveIf(); }
      else if(roll<45&&live.length){ const r=live[0]; act=`${nm} ${r.item} 종료`; await card.locator(`.now[data-item="${r.item}"]`).getByRole('button',{name:'종료',exact:true}).click(); if(rnd(3)===0&&r.item==='모유'){act+=' 두 번'; await card.getByRole('button',{name:'종료',exact:true}).first().click();} if(r.item==='분유') await saveIf(); }
      else if(roll<60){ const say=`${nm.slice(1)} ${['분유 70','모유','수면','분유','소변'][rnd(5)]}`; act='시리: '+say; const t=await (await fetch(srv.execUrl,{method:'POST',body:JSON.stringify({siri:siriKey,say})})).text(); act+=' → '+t; if(/실패/.test(t)) note('시리 실패',{act}); undoable=false;
        if(rnd(3)===0&&/저장|시작|종료/.test(t)){ await flush(); verify(await loc(),await page.evaluate(()=>Date.now()),act); const u=await (await fetch(srv.execUrl,{method:'POST',body:JSON.stringify({siri:siriKey,say:'삭제해 줘'})})).text(); undos++; await flush(); const a=await loc(); if(norm(a)!==norm(before)) note('시리 삭제가 원래대로 안 됨',{act:act+' / 삭제해 줘 → '+u,before:show(before,id),recs:show(a,id)}); act+=' / 삭제 → '+u; } }
      else { // 오늘 탭의 창과 같은 함수로 수정·삭제·지난 기록
        const now=await page.evaluate(()=>Date.now()); const mine=before.filter(r=>r.babyId===id&&(r.item==='수면'||FEEDS.includes(r.item))&&now-r.start<20*36e5);
        const pick=mine[rnd(Math.max(1,mine.length))]; const d1=(rnd(81)-40)*MIN, d2=(rnd(81)-40)*MIN, mode=roll<75?'edit':roll<87?'del':'past';
        const past={item:FEEDS[rnd(2)],start:Math.floor((now-(20+rnd(600))*MIN)/MIN)*MIN,len:(5+rnd(25))*MIN};
        if(mode!=='past'&&!pick) continue;
        const res=await page.evaluate(async({mode,pick,d1,d2,past,id})=>{ const s=await import('/js/sync.js'),st=await import('/js/store.js'),{toast}=await import('/js/ui/toast.js'); const now=Date.now(); let undo;
          if(mode==='del'){const cur={...st.state.records.get(pick.id)}; s.deleteRecord(pick.id); const z=s.sleepAfterDelete(cur); undo=()=>{z?.undo();s.restoreRecord(pick.id)}; window.__u=undo; return `${pick.item} 삭제${z?z.text:''}`;}
          if(mode==='past'){const end=past.start+past.len; if(end>now) return null; const {clash}=await import('/js/rules.js'); if(clash(st.list(),{id:'',babyId:id,item:past.item,start:past.start,end},['분유','모유','유축수유'])) return null; const r=s.addRecord({babyId:id,item:past.item,start:past.start,end,ml:past.item==='분유'?70:null}); const z=s.sleepAfterPast(id,past.item,past.start,end); window.__u=()=>{z?.undo();s.deleteRecord(r.id)}; return `지난 ${past.item} 추가${z?z.text:''}`;}
          const old={...st.state.records.get(pick.id)}, p={start:old.start+d1}; if(old.end!==null) p.end=old.end+d2; const e=p.end??null; if(p.start>now||e!==null&&(e<=p.start||e>now)) return null;
          const {clash}=await import('/js/rules.js'); if(clash(st.list(),{...old,...p},['분유','모유','유축수유'],old.item==='수면')) return null; const before=Object.fromEntries(Object.keys(p).map(k=>[k,old[k]])); s.updateRecord(old.id,p); const z=s.sleepAfterEdit(old,{...old,...p}); window.__u=()=>{z?.undo();s.updateRecord(old.id,before)}; return `${old.item} 수정${z?z.text:''}`; },{mode,pick,d1,d2,past,id});
        if(!res) continue; act=`${nm} ${res}`; if(pick&&mode!=='past') act+=` [${hm(pick.start)}~${hm(pick.end)}${mode==='edit'?` 시작${d1/MIN} 끝${d2/MIN}분`:''}]`; else act+=` [${hm(past.start)}~${hm(past.start+past.len)}]`;
        if(rnd(4)===0){ await page.evaluate(()=>window.__u()); undos++; await flush(); const a=await loc(); if(norm(a)!==norm(before)) note('취소가 원래대로 안 됨',{act,before:show(before,id),recs:show(a,id)}); act+=' / 취소'; }
        undoable=false;
      }
      if(undoable&&rnd(4)===0){ const c=page.locator('.toast:not(.hide)').getByRole('button',{name:'취소',exact:true}); if(await c.count()){ await c.click(); undos++; await flush(); const a=await loc(); if(norm(a)!==norm(before)) note('취소가 원래대로 안 됨',{act,before:show(before,id),recs:show(a,id)}); act+=' / 취소'; } }
    }catch(e){ crashed.push({seed,act,e:String(e).slice(0,250)}); await page.keyboard.press('Escape'); await page.reload(); await page.waitForSelector('.baby'); }
    ops++; const k=act.replace(/\[.*?\]/,'').replace(/김(?:시영|하준) |(?:시영|하준) |\d+/g,'').split(' → ')[0]; kinds[k]=(kinds[k]||0)+1; trace.push(act);
    await flush(); const a=await loc(), s=await serverRecs(srv,fam.k); if(norm(a)!==norm(s)) note('휴대폰과 시트가 다름',{act});
    verify(a,await page.evaluate(()=>Date.now()),act);
  }
  if(errors.length) note('화면 오류',{act:errors[0]});
  await srv.close();
}
await Promise.all([1,2,3,4,5,6].map(n=>worker(n+(+process.argv[3]||0)).catch(e=>crashed.push({n,e:String(e.stack).slice(0,500)}))));
await b.close(); console.log({ops,checks,undos}); console.log(JSON.stringify(kinds)); console.log('CRASH',crashed.length,JSON.stringify(crashed.slice(0,4),null,1));
for(const [k,v] of found){ console.log('\n##',k,v.n); console.log(JSON.stringify(v.ex.slice(0,2),null,1)); }
process.exit(0);
