// 화면 모의실험: 무작위 기록 × 화면 크기 14가지 × 아기 1~4명에서 겹침·잘림·대비를 찾음. node tests/sim/screens.mjs [밀리초] [씨앗]
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from '../e2e/pw.mjs';
import { startServer } from '../e2e/server.mjs';
import { setupFamily, seedBabies, openPhone, addRecs } from '../e2e/helpers.mjs';
import { auditView, layoutView } from '../e2e/audit-lib.mjs';
const LIMIT=+process.argv[2]||60e3, off=+process.argv[3]||0, M=6e4, H=60*M, D=mkdtempSync(join(tmpdir(),'todak-sim-'))+'/';
const SZ=[[1024,768],[1180,820],[1280,800],[1366,1024],[768,1024],[820,1180],[800,1280],[962,601],[1024,600],[375,667],[390,844],[360,780],[320,568],[412,915]];
const NAMES=['김시영','김하준','서아','남궁하은','지우'], b=await chromium.launch(), found=new Map(); let views=0,homes=0,taps=0;
const T=Date.now();
async function worker(seed){ let x=seed*7919+17; const rnd=n=>(x=(x*1103515245+12345)%2147483648,Math.floor(x/65536)%n), pick=a=>a[rnd(a.length)];
 const note=(k,d)=>{ if(!found.has(k)) found.set(k,{n:0,ex:[]}); const f=found.get(k); f.n++; if(f.ex.length<2) f.ex.push(d); };
 while(Date.now()-T<LIMIT){
  const n=pick([1,2,2,2,2,3,4]), NOW=Date.parse('2026-12-25T00:00:00+09:00')+rnd(1440)*M+rnd(60)*1000, srv=await startServer(); srv.google.setNow(NOW);
  const fam=await setupFamily(srv), bs=await seedBabies(srv,fam.k,Array.from({length:n},(_,i)=>({name:NAMES[(seed+i)%5],birth:NOW-(5+rnd(400))*24*H}))), recs=[];
  for(const y of bs){ let t=NOW-(24+rnd(48))*H; while(t<NOW-H){ const e=Math.min(NOW-M,t+(5+rnd(40))*M); recs.push({babyId:y.id,item:pick(['분유','분유','모유']),start:t,end:e,ml:null}); if(recs.at(-1).item==='분유') recs.at(-1).ml=10+rnd(30)*10; t=e+(60+rnd(180))*M; }
   for(const it of ['소변','대변']) for(let i=rnd(6);i>0;i--) recs.push({babyId:y.id,item:it,start:NOW-rnd(40*60)*M,poo:it==='소변'?pick(['','소','중','대']):pick(['','소','대','노랑/보통',`${pick(['소','중','대'])}/${pick(['노랑','초록','갈색','검정','빨강'])}/${pick(['묽음','보통','단단'])}`,'묽음'])});
   if(rnd(3)) recs.push({babyId:y.id,item:'체온',start:NOW-rnd(3000)*M,value:pick([36.5,37.4,38,39.9])}); if(rnd(3)) recs.push({babyId:y.id,item:'체중',start:NOW-rnd(20000)*M,value:pick([3,10.55,12.34])});
   if(rnd(2)) recs.push({babyId:y.id,item:'특이사항',start:NOW-rnd(3000)*M,memo:pick(['유산균','예방접종 2차 맞고 밤새 보챔, 열은 없음, 내일 병원 전화','약','비타민디 400단위 먹임'])});
   const live=rnd(4); if(live<3) recs.push({babyId:y.id,item:pick(['수면','수면','분유','모유']),start:NOW-pick([5000,M*3,59*M,2*H+31*M,13*H+7*M]),end:null}); }
  await addRecs(srv,fam.k,recs);
  for(let q=0;q<2;q++){ const [w,h]=pick(SZ), scheme=pick(['light','dark']), tag=`${w}x${h} ${scheme} 아기${n}명 ${new Date(NOW+9*H).toISOString().slice(11,16)}`; const {page,errors}=await openPhone(b,srv,{k:fam.k,width:w,height:h,scheme,clock:NOW}); page.setDefaultTimeout(5000);
   try{ await page.waitForSelector('.baby,.tcard');
    const chk=async v=>{ views++; await page.evaluate(()=>document.getAnimations().forEach(a=>{try{a.finish()}catch{}})); const f=[...await auditView(page,v),...await layoutView(page,v)]; if(f.length) await page.screenshot({path:`${D}F-${seed}-${found.size}.png`}); for(const z of f) if(!(z.kind==='잘림'&&/(when.num|tm.num) > span/.test(z.sel))&&!(z.kind==='값잘림'&&/\.txt|비타민디|예방접종/.test(z.sel))&&!(z.kind==="겹침"&&/tm.num > span "· \d/.test(z.sel))&&!(z.kind==='겹침'&&/예방접종|비타민디/.test(z.detail+z.sel))) note(`${v} ${z.kind} ${z.sel.replace(/\d+/g,'N')}`,{tag,d:z.detail,shot:`F-${seed}-${found.size}`}); };
    homes++; await chk('홈');
    // 버튼 글이 마지막 기록과 맞는지
    const tl=await page.evaluate(()=>[...document.querySelectorAll('.tl8')].map(e=>({b:e.closest('[data-baby]').dataset.baby,i:e.dataset.item,v:e.querySelector('.v').textContent,w:e.querySelector('.w').textContent})));
    for(const t of tl) if(['소변','대변'].includes(t.i)){ const l=recs.filter(r=>r.babyId===t.b&&r.item===t.i).sort((p,q)=>q.start-p.start)[0]; const p=(l?.poo||'').split('/').filter(Boolean), want=!l?'':p.length===1&&['소','중','대'].includes(p[0])?'양 · '+p[0]:p.join(' · '); if(t.v&&t.v!==want) note('버튼 글 틀림',{tag,t,want}); if(!l&&!q&&t.w!=='기록 없음') note('기록 없음 틀림',{tag,t}); }
    // 눌러 보기: 종료/시작 뒤 화면
    const live=page.locator('.now[data-item]:not(.done) button,.lv:not(.done) .btn'); if(await live.count()&&rnd(2)){ await live.first().click(); taps++; await page.waitForTimeout(300); if(await page.locator('.sheet:not(.closing)').count()){ await chk('종료 창'); await page.locator('.sheet:not(.closing)').last().getByRole('button',{name:'저장',exact:true}).click(); } await page.waitForTimeout(500); await page.clock.fastForward(8000); await chk('종료 뒤 홈'); }
    else { const it=pick(['소변','대변','체온','체중','특이사항']); await page.locator(`.a8[data-item="${it}"],.tl8[data-item="${it}"]`).last().click(); taps++; await chk(it+' 창'); await page.keyboard.press('Escape'); await page.waitForTimeout(500); if(await page.locator('.sheet:not(.closing)').count()) { await page.reload(); await page.waitForSelector('.baby,.tcard'); } }
    for(const t of ['오늘','통계','설정']){ await page.locator('.tabbar button',{hasText:t}).click(); await page.waitForTimeout(250); await chk(t); if(t==='통계') for(const c of ['sleep','diaper','temp','weight']){ await page.locator(`[data-cat=${c}]`).click(); await page.waitForTimeout(120); await chk('통계 '+c); } if(t==='오늘'){ const l=page.locator('[data-view="today"] .seg button',{hasText:'목록'}); if(await l.count()&&await l.first().isVisible()){ await l.first().click(); await page.waitForTimeout(250); await chk('목록'); } } }
    // 설정 안 화면과 뒤로가기: 가족·홈 버튼 → 설정 → 홈
    for(const v of ['family','buttons']){ await page.locator(`[data-row=${v}]`).click(); await page.waitForSelector(`[data-view=${v}] .pg`); await chk(v); await page.evaluate(()=>history.back()); await page.waitForSelector('[data-view=settings] .mecard',{timeout:3000}); }
    await page.evaluate(()=>history.back()); await page.waitForSelector('[data-view=home]',{timeout:3000});
   }catch(e){ note('멈춤 '+String(e).slice(0,160),{tag}); await page.screenshot({path:`${D}F-${seed}-x.png`}); }
   if(errors.length) note('화면 오류 '+errors[0],{tag}); await page.context().close(); }
  await srv.close(); } }
await Promise.all([1,2,3,4].map(i=>worker(i+off))); console.log('화면 사진:',D); console.log({views,homes,taps,문제:found.size}); for(const [k,v] of found) console.log('##',v.n,k,JSON.stringify(v.ex)); process.exit(0);
