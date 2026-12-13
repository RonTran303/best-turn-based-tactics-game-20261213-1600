'use strict';
/* PRISM WARDENS — original turn-based tactics.
   Hook: every enemy telegraphs its next strike in red; prism tiles refract
   your attack into a second target. 6 campaign missions, skirmish, endless,
   daily seed. 8 warden classes, 7 enemy kinds + boss, terrain, forecast,
   counterattacks, flanking, status effects, XP/levels. No external assets:
   every unit and tile is drawn in code. */
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const W = 1280, H = 800;
const COLS = 12, ROWS = 9, TILE = 64, BX = 24, BY = 96;
const PX = 812; // right panel x

// ---------- seeded rng ----------
let seed = 1;
function srand(s){ seed = (s >>> 0) || 1; }
function rnd(){ seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function ri(a,b){ return a + Math.floor(rnd() * (b - a + 1)); }
function pick(arr){ return arr[Math.floor(rnd() * arr.length)]; }
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const dist=(a,b)=>Math.abs(a.x-b.x)+Math.abs(a.y-b.y);
const key=(x,y)=>x+','+y;

// ---------- audio (tiny synth) ----------
let AC=null;
function beep(f,d,type,g){ try{ AC=AC||new (window.AudioContext||window.webkitAudioContext)();
  const o=AC.createOscillator(), gn=AC.createGain(); o.type=type||'sine'; o.frequency.value=f;
  gn.gain.setValueAtTime(g||0.05,AC.currentTime); gn.gain.exponentialRampToValueAtTime(0.0001,AC.currentTime+(d||0.12));
  o.connect(gn).connect(AC.destination); o.start(); o.stop(AC.currentTime+(d||0.12)); }catch(e){} }
const sfx={ select:()=>beep(660,.07,'sine',.04), move:()=>beep(330,.09,'triangle',.04),
  hit:()=>beep(160,.16,'sawtooth',.06), crit:()=>{beep(880,.1,'square',.05);setTimeout(()=>beep(1320,.14,'square',.05),70);},
  heal:()=>beep(990,.2,'sine',.05), die:()=>beep(110,.3,'sawtooth',.06), win:()=>{[523,659,784,1046].forEach((f,i)=>setTimeout(()=>beep(f,.22,'triangle',.06),i*130));} };

// ---------- data ----------
const TERRAIN={
  '.':{name:'Meadow',cost:1,def:0,avo:0, col:'#7fae56',col2:'#74a34e'},
  'R':{name:'Road',cost:1,def:0,avo:0,col:'#c9b183',col2:'#bfa478'},
  'F':{name:'Forest',cost:2,def:2,avo:20,col:'#3f7a44',col2:'#356b3b'},
  'H':{name:'Hill',cost:2,def:1,avo:10,col:'#a98d5f',col2:'#9c7f53',hill:true},
  '~':{name:'River',cost:99,def:0,avo:0,col:'#3d7fb8',col2:'#3573a8',water:true},
  '=':{name:'Bridge',cost:1,def:0,avo:0,col:'#9a6b43',col2:'#8a5f3a'},
  'S':{name:'Shrine',cost:1,def:2,avo:10,col:'#d8cfae',col2:'#cabd96',heal:6},
  'P':{name:'Prism tile',cost:1,def:0,avo:0,col:'#8fd8e8',col2:'#7cc9dd',prism:true},
  '#':{name:'Rock',cost:99,def:0,avo:0,col:'#6d6d78',col2:'#5f5f6a',wall:true},
};
const CLASSES={
  blade:{name:'Blade',hp:30,atk:11,def:5,spd:7,mov:5,rng:[1,1],hit:92,col:'#3b6fd4',accent:'#ffd75e',
    ab:[{n:'Crescent Arc',d:'Hit all adjacent foes',type:'aoe',r:1,mult:0.8,cd:3},
        {n:'Guard Stance',d:'+6 DEF, shield',type:'shield',cd:3}]},
  lancer:{name:'Lancer',hp:28,atk:12,def:4,spd:8,mov:6,rng:[1,1],hit:90,col:'#2a9d8f',accent:'#e9f5ec',
    ab:[{n:'Piercing Charge',d:'150% dmg, ignores DEF',type:'pierce',mult:1.5,cd:3},
        {n:'Sweep',d:'Adjacent foes, stun chance',type:'aoe',r:1,mult:0.7,stun:0.5,cd:4}]},
  archer:{name:'Archer',hp:22,atk:11,def:2,spd:9,mov:5,rng:[2,3],hit:94,col:'#57a639',accent:'#ffe9a8',
    ab:[{n:'Rain of Arrows',d:'3x3 volley at range',type:'volley',r:1,mult:0.75,cd:4},
        {n:'Pinning Shot',d:'Damage + stun',type:'shot',mult:0.9,stun:0.8,cd:3}]},
  mage:{name:'Pyre Mage',hp:20,atk:14,def:1,spd:6,mov:4,rng:[1,2],hit:88,col:'#c75146',accent:'#ffb35c',magic:true,
    ab:[{n:'Fireball',d:'3x3 blast + burn',type:'volley',r:1,mult:1.0,burn:true,cd:4},
        {n:'Flame Lance',d:'170% magic dmg',type:'shot',mult:1.7,cd:3}]},
  cleric:{name:'Tide Cleric',hp:23,atk:8,def:3,spd:7,mov:5,rng:[1,2],hit:90,col:'#e8e3d5',accent:'#4db6d6',magic:true,
    ab:[{n:'Mend',d:'Heal ally 16 HP',type:'heal',amt:16,cd:2},
        {n:'Tide Blessing',d:'Heal all allies 7',type:'healall',amt:7,cd:5}]},
  shade:{name:'Shade',hp:24,atk:12,def:2,spd:12,mov:6,rng:[1,1],hit:96,col:'#5b4a8a',accent:'#c9b8ff',crit:25,
    ab:[{n:'Backstab',d:'200% from behind',type:'shot',mult:2.0,cd:3},
        {n:'Venom Edge',d:'Damage + poison',type:'shot',mult:0.8,poison:true,cd:3}]},
  aegis:{name:'Aegis',hp:38,atk:9,def:9,spd:4,mov:4,rng:[1,1],hit:88,col:'#8a8f98',accent:'#ffd75e',
    ab:[{n:'Shield Wall',d:'Allies near: +4 DEF',type:'wall',cd:4},
        {n:'Slam',d:'130% dmg + stun',type:'shot',mult:1.3,stun:0.7,cd:3}]},
  rider:{name:'Storm Rider',hp:27,atk:11,def:4,spd:11,mov:8,rng:[1,1],hit:91,col:'#d98a2b',accent:'#fff3d6',
    ab:[{n:'Storm Charge',d:'160% after moving far',type:'shot',mult:1.6,cd:3},
        {n:'Rally',d:'Allies +2 ATK 2 turns',type:'rally',cd:5}]},
};
const ENEMIES={
  husk:{name:'Husk',hp:24,atk:9,def:3,spd:5,mov:4,rng:[1,1],hit:85,col:'#7a6a53',accent:'#d8c9a3'},
  brute:{name:'Brute',hp:40,atk:13,def:5,spd:3,mov:4,rng:[1,1],hit:80,col:'#8a4a3a',accent:'#ffb35c'},
  spitter:{name:'Spitter',hp:20,atk:11,def:1,spd:6,mov:4,rng:[2,3],hit:86,col:'#6a9a3f',accent:'#d6f2a8',poison:true},
  wraith:{name:'Wraith',hp:21,atk:12,def:1,spd:10,mov:6,rng:[1,1],hit:92,col:'#4a4a6e',accent:'#b8c9ff',magic:true},
  cultist:{name:'Cultist',hp:21,atk:12,def:2,spd:6,mov:4,rng:[1,2],hit:87,col:'#6e2a4a',accent:'#ff9ac2',magic:true},
  sentinel:{name:'Sentinel',hp:34,atk:10,def:8,spd:4,mov:3,rng:[1,1],hit:84,col:'#5a5f6e',accent:'#ffd75e'},
  hound:{name:'Gloom Hound',hp:19,atk:10,def:2,spd:12,mov:7,rng:[1,1],hit:90,col:'#3a3a44',accent:'#ff6b6b'},
  tyrant:{name:'Prism Tyrant',hp:85,atk:16,def:7,spd:6,mov:4,rng:[1,3],hit:90,col:'#2a1a4a',accent:'#8fd8e8',magic:true,boss:true},
};
const HEROES=[
  {id:'mira',name:'Mira',cls:'blade'},{id:'tomas',name:'Tomas',cls:'lancer'},
  {id:'wren',name:'Wren',cls:'archer'},{id:'sol',name:'Sol',cls:'mage'},
  {id:'nami',name:'Nami',cls:'cleric'},{id:'vex',name:'Vex',cls:'shade'},
  {id:'bast',name:'Bast',cls:'aegis'},{id:'kaia',name:'Kaia',cls:'rider'},
];
const MISSIONS=[
 {name:'1 · The Sunken Ford',obj:'rout',objText:'Rout the enemy force',turns:0,
  brief:'Husks hold the ford. Cross the bridge, use the forest for cover.',
  map:['..FF....FF..','..FF..~~....','....R.~~.FF.','.FF.R.==..F.','....R.~~....','..P.R.~~.FF.','.FF.R.~~....','....R...HH..','..FF....HH..'],
  heroes:[[1,4],[1,5],[0,3],[0,6]],foes:[['husk',9,3],['husk',10,5],['spitter',10,2],['hound',8,6],['husk',9,7]]},
 {name:'2 · Shrine of Bent Light',obj:'seize',objText:'Seize the shrine (stand on S)',turns:0,
  brief:'Take the shrine before the cult seals it. Prism tiles refract attacks.',
  map:['.FF....FF...','....HH......','..F.HH..P...','....R....FF.','..P.R.S...F.','....R....FF.','..F....P....','....HH......','.FF....FF...'],
  heroes:[[1,4],[1,3],[0,5],[1,5],[0,4]],foes:[['cultist',8,4],['husk',7,3],['husk',7,5],['wraith',9,2],['spitter',10,6],['sentinel',8,4-1]]},
 {name:'3 · Emberwood Ambush',obj:'rout',objText:'Rout the ambush — mind the burn',turns:0,
  brief:'Cultists in the trees. Forest cuts their hit chance; hills extend range.',
  map:['FFFFFFFFFFFF','FF..F..F..FF','F...RR....F.','..F.RR.F....','....RR...P..','..F.RR.F....','F...RR....F.','FF..F..F..FF','FFFFFFFFFFFF'],
  heroes:[[5,4],[4,4],[5,3],[6,5],[4,5]],foes:[['cultist',2,2],['cultist',9,2],['hound',2,6],['hound',9,6],['wraith',6,1],['brute',6,7],['spitter',10,4]]},
 {name:'4 · Hold the Causeway',obj:'survive',objText:'Survive 6 turns',turns:6,
  brief:'Waves come down the causeway. Aegis up front, archers on the hills.',
  map:['~~....HH....','~~..F.HH..F.','~~....R.....','~~..P.R..F..','~~====R=====','~~..P.R..F..','~~....R.....','~~..F.HH..F.','~~....HH....'],
  heroes:[[6,4],[5,3],[5,5],[6,2],[6,6]],foes:[['husk',10,4],['hound',11,3],['hound',11,5],['spitter',10,2],['brute',11,4],['wraith',10,6]]},
 {name:'5 · The Glass Reef',obj:'rout',objText:'Rout the reef guard',turns:0,
  brief:'Prism tiles everywhere. Stand on light, strike twice.',
  map:['.P..~~..P...','....~~......','..F.~~.FF...','.P..==...P..','....~~.S....','..P.~~......','....~~.FF.P.','..F.~~......','.P..~~..P...'],
  heroes:[[1,4],[1,3],[0,5],[2,4],[1,5],[0,3]],foes:[['sentinel',8,4],['cultist',9,2],['cultist',9,6],['wraith',7,4],['brute',9,4],['spitter',10,3],['hound',8,7]]},
 {name:'6 · The Prism Tyrant',obj:'boss',objText:'Defeat the Prism Tyrant',turns:0,
  brief:'Its prism blast is telegraphed a turn ahead. Never end grouped in red.',
  map:['....HH......','..F.HH..F...','....R.......','..P.R..P....','....R.S.....','..P.R..P....','....R.......','..F.HH..F...','....HH......'],
  heroes:[[1,4],[1,3],[1,5],[0,4],[2,4],[0,3]],foes:[['tyrant',9,4],['sentinel',8,3],['sentinel',8,5],['cultist',10,2],['cultist',10,6],['wraith',7,4],['hound',8,1],['hound',8,7]]},
];

// ---------- state ----------
let G=null;
const roster={}; HEROES.forEach(h=>roster[h.id]={lv:1,xp:0});
let unlocked=1, mode='campaign';
function tileAt(x,y){ if(x<0||y<0||x>=COLS||y>=ROWS) return '#'; return G.map[y][x]; }
function terr(x,y){ return TERRAIN[tileAt(x,y)]||TERRAIN['.']; }
function unitAt(x,y){ return G.units.find(u=>u.hp>0&&u.x===x&&u.y===y); }
function heroes(){ return G.units.filter(u=>u.side==='hero'&&u.hp>0); }
function foes(){ return G.units.filter(u=>u.side==='foe'&&u.hp>0); }
function makeUnit(side,kind,name,x,y,lv){
  const b=side==='hero'?CLASSES[kind]:ENEMIES[kind]; const L=lv||1;
  return {side,kind,name,x,y,lv:L,maxhp:b.hp+(L-1)*3,hp:b.hp+(L-1)*3,
    atk:b.atk+Math.floor((L-1)*1.2),def:b.def+Math.floor((L-1)/2),spd:b.spd,mov:b.mov,
    rng:b.rng.slice(),hit:b.hit,col:b.col,accent:b.accent,magic:!!b.magic,crit:b.crit||8,
    poisonAtk:!!b.poison,boss:!!b.boss,acted:false,moved:false,cd:[0,0],status:{},
    face:side==='hero'?1:-1,flash:0,heroId:null};
}
function startMission(idx,opts){
  opts=opts||{}; const m=MISSIONS[idx];
  srand(opts.seed||(1000+idx*77));
  G={screen:'play',mission:idx,map:m.map.slice(),units:[],turn:1,phase:'player',
     sel:null,reach:null,forecast:null,ability:null,log:[],effects:[],floaters:[],
     objective:m.obj,objText:m.objText,turnLimit:m.turns||0,over:null,blast:null,
     cursor:{x:1,y:4},anim:0,shake:0,mode:opts.mode||'campaign',wave:1};
  m.heroes.forEach((p,i)=>{ const h=HEROES[i]; const u=makeUnit('hero',h.cls,h.name,p[0],p[1],roster[h.id].lv);
    u.heroId=h.id; G.units.push(u); });
  m.foes.forEach(f=>G.units.push(makeUnit('foe',f[0],ENEMIES[f[0]].name,f[1],f[2],1+Math.floor(idx/2))));
  log(m.name+' — '+m.objText); log(m.brief);
  computeIntents();
}
function startSkirmish(seedVal,endless){
  srand(seedVal); mode=endless?'endless':'skirmish';
  const chars=['.','.','.','.','F','F','H','R','P'];
  const map=[]; for(let y=0;y<ROWS;y++){ let row=''; for(let x=0;x<COLS;x++)
    row+= (x<3||x>8)? pick(['.','.','F','H','P']) : pick(chars); map.push(row); }
  map[4]=map[4].substring(0,5)+'S'+map[4].substring(6);
  G={screen:'play',mission:-1,map,units:[],turn:1,phase:'player',sel:null,reach:null,
     forecast:null,ability:null,log:[],effects:[],floaters:[],objective:'rout',
     objText:endless?'Endless — survive the waves':'Skirmish — rout the enemy',turnLimit:0,
     over:null,blast:null,cursor:{x:1,y:4},anim:0,shake:0,mode,wave:1};
  HEROES.slice(0,6).forEach((h,i)=>{ const u=makeUnit('hero',h.cls,h.name,1,1+i,roster[h.id].lv);
    u.heroId=h.id; G.units.push(u); });
  spawnWave(6); log(G.objText); computeIntents();
}
function spawnWave(n){
  const kinds=Object.keys(ENEMIES).filter(k=>k!=='tyrant');
  for(let i=0;i<n;i++){ let x,y,tries=0;
    do{ x=ri(8,11); y=ri(0,8); tries++; }while(unitAt(x,y)&&tries<40);
    if(!unitAt(x,y)) G.units.push(makeUnit('foe',pick(kinds),ENEMIES[pick(kinds)].name,x,y,1+G.wave-1)); }
  G.units.forEach(u=>{ if(u.side==='foe') u.name=ENEMIES[u.kind].name; });
}
function log(s){ G.log.unshift(s); if(G.log.length>7) G.log.pop(); }
function floater(x,y,text,col){ G.floaters.push({x,y,text,col:col||'#fff',t:0}); }

// ---------- movement / ranges ----------
function reachable(u){
  const cost={}; cost[key(u.x,u.y)]=0; const q=[[u.x,u.y]];
  while(q.length){ const [x,y]=q.shift(); const c=cost[key(x,y)];
    for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){ const nx=x+dx,ny=y+dy;
      if(nx<0||ny<0||nx>=COLS||ny>=ROWS) continue;
      const t=terr(nx,ny); if(t.cost>=99) continue;
      const occ=unitAt(nx,ny); if(occ&&occ.side!==u.side) continue;
      const nc=c+t.cost; if(nc>u.mov) continue;
      if(cost[key(nx,ny)]===undefined||nc<cost[key(nx,ny)]){ cost[key(nx,ny)]=nc; q.push([nx,ny]); } } }
  // cannot stop on an ally
  for(const k in cost){ const [x,y]=k.split(',').map(Number); const o=unitAt(x,y);
    if(o&&o!==u) delete cost[k]; }
  return cost;
}
function rangeOf(u,x,y){ // weapon range band from a tile (hill extends ranged)
  let [lo,hi]=u.rng; if(terr(x,y).hill&&hi>1) hi+=1; return [lo,hi];
}
function canHitFrom(u,x,y,t){ const d=Math.abs(x-t.x)+Math.abs(y-t.y);
  const [lo,hi]=rangeOf(u,x,y); return d>=lo&&d<=hi; }
function attackTiles(u){ const s=new Set(); const reach=reachable(u);
  for(const k in reach){ const [x,y]=k.split(',').map(Number);
    for(let dx=-4;dx<=4;dx++) for(let dy=-4;dy<=4;dy++){ const tx=x+dx,ty=y+dy;
      if(tx<0||ty<0||tx>=COLS||ty>=ROWS) continue;
      const d=Math.abs(dx)+Math.abs(dy); const [lo,hi]=rangeOf(u,x,y);
      if(d>=lo&&d<=hi) s.add(key(tx,ty)); } }
  return s; }
function flankBonus(att,def){
  const allies=G.units.filter(u=>u.side===att.side&&u.hp>0&&u!==att&&dist(u,def)===1);
  return allies.length?2:0;
}
function forecast(att,def,fromX,fromY,mult,pierce){
  fromX=fromX===undefined?att.x:fromX; fromY=fromY===undefined?att.y:fromY;
  const t=terr(def.x,def.y);
  let dmg=att.atk*(mult||1)+(att.status.rally?2:0)+flankBonus(att,def);
  if(!att.magic&&!pierce) dmg-=def.def+(def.status.shield?6:0)+(def.status.wall?4:0);
  if(att.magic) dmg-=Math.floor(def.def/2);
  dmg=Math.max(1,Math.round(dmg-t.def));
  let hit=att.hit-t.avo+(terr(fromX,fromY).hill?10:0)-(def.spd-att.spd)*2;
  hit=clamp(Math.round(hit),35,100);
  const crit=clamp(att.crit+(flankBonus(att,def)?10:0),0,60);
  let counter=null;
  if(def.hp>dmg&&canHitFrom(def,def.x,def.y,{x:fromX,y:fromY})){
    let cd=Math.max(1,Math.round(def.atk-(att.magic?0:att.def)-terr(fromX,fromY).def));
    counter={dmg:cd,hit:clamp(def.hit-terr(fromX,fromY).avo,35,100)};
  }
  return {dmg,hit,crit,counter,lethal:dmg>=def.hp};
}
// enemy intent: who each foe will strike next phase (telegraph)
function computeIntents(){
  if(!G) return; G.intents=[];
  for(const f of foes()){ if(f.status.stun) continue;
    const reach=reachable(f); let best=null;
    for(const h of heroes()){ for(const k in reach){ const [x,y]=k.split(',').map(Number);
      if(canHitFrom(f,x,y,h)){ const fc=forecast(f,h,x,y);
        const score=fc.dmg+(fc.lethal?50:0)-dist(f,h);
        if(!best||score>best.score) best={foe:f,target:h,fromX:x,fromY:y,dmg:fc.dmg,lethal:fc.lethal,score}; } } }
    if(best) G.intents.push(best);
  }
}

// ---------- combat ----------
function gainXp(u,amt){ if(!u.heroId) return; const r=roster[u.heroId]; r.xp+=amt;
  if(r.xp>=100){ r.xp-=100; r.lv++; log(u.name+' reached level '+r.lv+'!'); floater(u.x,u.y,'LEVEL UP','#ffd75e'); } }
function hurt(u,dmg,src){
  u.hp-=dmg; u.flash=8; floater(u.x,u.y,'-'+dmg,u.side==='hero'?'#ff8a8a':'#ffe28a');
  G.effects.push({type:'slash',x:u.x,y:u.y,t:0});
  if(u.hp<=0){ u.hp=0; sfx.die(); log(u.name+' falls!'); floater(u.x,u.y,'KO','#ff6b6b');
    if(src) gainXp(src,u.boss?100:45); }
}
function strike(att,def,mult,pierce,opts){
  opts=opts||{}; const fc=forecast(att,def,att.x,att.y,mult,pierce);
  att.face=def.x>=att.x?1:-1;
  if(rnd()*100>fc.hit&&!opts.sure){ floater(def.x,def.y,'MISS','#cfd8ff'); log(att.name+' misses '+def.name); return false; }
  let dmg=fc.dmg; const crit=rnd()*100<fc.crit;
  if(crit){ dmg=Math.round(dmg*1.8); sfx.crit(); floater(def.x,def.y,'CRIT!','#ffd75e'); } else sfx.hit();
  hurt(def,dmg,att); log(att.name+' hits '+def.name+' for '+dmg+(crit?' (crit)':''));
  if(opts.burn&&def.hp>0) def.status.burn=2;
  if(opts.poison&&def.hp>0) def.status.poison=3;
  if(opts.stun&&def.hp>0&&rnd()<opts.stun){ def.status.stun=1; floater(def.x,def.y,'STUN','#c9b8ff'); }
  if(att.poisonAtk&&def.hp>0) def.status.poison=3;
  // prism refraction: standing on a prism tile splits the attack
  if(terr(att.x,att.y).prism&&def.hp>=0){
    const others=foes().concat(heroes()).filter(u=>u.side!==att.side&&u!==def&&u.hp>0&&dist(att,u)<=3)
      .sort((a,b)=>dist(att,a)-dist(att,b));
    if(others.length){ const t2=others[0]; const d2=Math.max(1,Math.round(dmg/2));
      G.effects.push({type:'beam',x1:att.x,y1:att.y,x2:t2.x,y2:t2.y,t:0});
      floater(t2.x,t2.y,'REFRACT -'+d2,'#8fd8e8'); hurt(t2,d2,att);
      log('Prism refracts into '+t2.name+' for '+d2); }
  }
  gainXp(att,12);
  return true;
}
function afterAction(u){ u.acted=true; G.sel=null; G.reach=null; G.forecast=null; G.ability=null;
  checkEnd(); computeIntents(); }
function checkEnd(){
  if(G.over) return;
  if(heroes().length===0){ G.over='defeat'; log('The wardens have fallen.'); return; }
  if(G.objective==='boss'&&!foes().some(f=>f.boss)){ win(); return; }
  if((G.objective==='rout')&&foes().length===0){
    if(G.mode==='endless'){ G.wave++; log('Wave '+G.wave+' approaches!'); spawnWave(5+G.wave);
      heroes().forEach(h=>{h.hp=Math.min(h.maxhp,h.hp+6);}); }
    else win(); return; }
}
function win(){ G.over='victory'; sfx.win();
  if(G.mode==='campaign'&&G.mission>=0) unlocked=Math.max(unlocked,Math.min(6,G.mission+2));
  heroes().forEach(h=>gainXp(h,30)); log('Victory!'); }
function useAbility(u,idx,target){
  const ab=CLASSES[u.kind].ab[idx]; if(u.cd[idx]>0) return false;
  u.cd[idx]=ab.cd;
  if(ab.type==='heal'){ const t=target||u; const amt=Math.min(ab.amt,t.maxhp-t.hp);
    t.hp+=amt; sfx.heal(); floater(t.x,t.y,'+'+amt,'#7be495'); log(u.name+' mends '+t.name+' +'+amt); }
  else if(ab.type==='healall'){ heroes().forEach(h=>{const a=Math.min(ab.amt,h.maxhp-h.hp);h.hp+=a;floater(h.x,h.y,'+'+a,'#7be495');});
    sfx.heal(); log(u.name+' calls the tide — all allies healed'); }
  else if(ab.type==='shield'){ u.status.shield=2; floater(u.x,u.y,'SHIELD','#8fd8e8'); log(u.name+' raises guard'); }
  else if(ab.type==='wall'){ heroes().forEach(h=>{if(dist(u,h)<=2)h.status.wall=2;});
    floater(u.x,u.y,'SHIELD WALL','#ffd75e'); log(u.name+' forms a shield wall'); }
  else if(ab.type==='rally'){ heroes().forEach(h=>h.status.rally=2);
    floater(u.x,u.y,'RALLY +ATK','#ffb35c'); log(u.name+' rallies the wardens'); }
  else if(ab.type==='aoe'){ foes().filter(f=>dist(u,f)<=ab.r).forEach(f=>strike(u,f,ab.mult,false,ab));
    log(u.name+': '+ab.n); }
  else if(ab.type==='volley'){ const cx=target.x,cy=target.y;
    G.effects.push({type:'blast',x:cx,y:cy,t:0});
    foes().filter(f=>Math.abs(f.x-cx)<=ab.r&&Math.abs(f.y-cy)<=ab.r).forEach(f=>strike(u,f,ab.mult,false,ab));
    log(u.name+': '+ab.n); }
  else if(ab.type==='pierce'||ab.type==='shot'){ strike(u,target,ab.mult,ab.type==='pierce',ab);
    if(target.hp>0) maybeCounter(u,target); log(u.name+': '+ab.n); }
  afterAction(u); return true;
}
function maybeCounter(att,def){
  if(def.hp<=0||def.status.stun) return;
  if(canHitFrom(def,def.x,def.y,att)){ const fc=forecast(def,att);
    if(rnd()*100<=fc.hit){ hurt(att,fc.dmg,def); log(def.name+' counters for '+fc.dmg); } }
}
function playerAttack(u,target){
  strike(u,target,1,false,{}); if(target.hp>0) maybeCounter(u,target); afterAction(u);
}
// ---------- enemy phase ----------
function enemyAct(f){
  if(f.hp<=0) return;
  if(f.status.stun){ log(f.name+' is stunned'); f.status.stun=0; return; }
  // boss telegraphed blast resolves / is set
  if(f.boss){
    if(G.blast&&G.blast.turn<G.turn){ const b=G.blast; G.blast=null;
      G.effects.push({type:'blast',x:b.x,y:b.y,t:0}); G.shake=6; sfx.crit();
      heroes().filter(h=>Math.abs(h.x-b.x)<=1&&Math.abs(h.y-b.y)<=1)
        .forEach(h=>hurt(h,14,f)); log('The Tyrant\'s prism blast detonates!'); }
    else if(G.turn%3===2){ const hs=heroes().slice().sort((a,b)=>dist(f,a)-dist(f,b));
      if(hs.length){ G.blast={x:hs[0].x,y:hs[0].y,turn:G.turn};
        log('The Tyrant marks a prism blast — move out of the red!'); } }
  }
  const reach=reachable(f); let best=null;
  for(const h of heroes()) for(const k in reach){ const [x,y]=k.split(',').map(Number);
    if(canHitFrom(f,x,y,h)){ const fc=forecast(f,h,x,y);
      const score=fc.dmg+(fc.lethal?60:0)-dist(f,{x,y});
      if(!best||score>best.score) best={h,x,y,score}; } }
  if(best){ f.x=best.x; f.y=best.y; strike(f,best.h,1,false,{});
    if(best.h.hp>0) maybeCounter(f,best.h); return; }
  // advance toward nearest hero
  let moveTo=null,bs=1e9;
  for(const k in reach){ const [x,y]=k.split(',').map(Number);
    const d=Math.min.apply(null,heroes().map(h=>Math.abs(x-h.x)+Math.abs(y-h.y)));
    const s=d*10+terr(x,y).def*-1; if(s<bs){bs=s;moveTo={x,y};} }
  if(moveTo){ f.x=moveTo.x; f.y=moveTo.y; }
}
function endPlayerTurn(){
  if(G.phase!=='player'||G.over) return;
  // seize objective
  if(G.objective==='seize'&&heroes().some(h=>tileAt(h.x,h.y)==='S')){ win(); return; }
  G.phase='enemy'; G.sel=null; G.reach=null; G.forecast=null; G.ability=null;
  log('— Enemy phase —');
  const queue=foes().slice().sort((a,b)=>b.spd-a.spd);
  let i=0;
  const step=()=>{ if(G.over){G.phase='player';return;}
    if(i<queue.length){ enemyAct(queue[i++]); computeIntents(); checkEnd();
      setTimeout(step,340); }
    else startPlayerTurn(); };
  setTimeout(step,300);
}
function tickStatus(u){
  if(u.status.burn){ hurt(u,4,null); floater(u.x,u.y,'BURN','#ffb35c'); u.status.burn--; }
  if(u.status.poison&&u.hp>0){ hurt(u,3,null); floater(u.x,u.y,'POISON','#a8e063'); u.status.poison--; }
  ['shield','wall','rally'].forEach(k=>{ if(u.status[k]) u.status[k]--; });
  u.cd=u.cd.map(c=>Math.max(0,c-1));
}
function startPlayerTurn(){
  G.turn++; G.phase='player';
  G.units.forEach(u=>{ if(u.hp>0) tickStatus(u); });
  heroes().forEach(h=>{ h.acted=false; h.moved=false;
    const t=terr(h.x,h.y); if(t.heal&&h.hp>0){ const a=Math.min(t.heal,h.maxhp-h.hp);
      if(a>0){h.hp+=a; floater(h.x,h.y,'SHRINE +'+a,'#7be495');} } });
  if(G.objective==='survive'&&G.turn>G.turnLimit){ win(); return; }
  log('— Turn '+G.turn+' — your move. Red arrows show enemy intent.');
  checkEnd(); computeIntents();
}

// ---------- drawing ----------
function rr(x,y,w,h,r){ ctx.beginPath(); ctx.moveTo(x+r,y); ctx.arcTo(x+w,y,x+w,y+h,r);
  ctx.arcTo(x+w,y+h,x,y+h,r); ctx.arcTo(x,y+h,x,y,r); ctx.arcTo(x,y,x+w,y,r); ctx.closePath(); }
function text(s,x,y,size,col,align,bold){ ctx.font=(bold?'700 ':'')+size+'px Georgia, serif';
  ctx.fillStyle=col||'#fff'; ctx.textAlign=align||'left'; ctx.textBaseline='middle'; ctx.fillText(s,x,y); }
function tileXY(x,y){ return [BX+x*TILE,BY+y*TILE]; }
function drawTile(x,y){
  const [px,py]=tileXY(x,y), c=tileAt(x,y), t=terr(x,y);
  ctx.fillStyle=((x+y)%2===0)?t.col:t.col2; ctx.fillRect(px,py,TILE,TILE);
  const hsh=((x*31+y*17)%7);
  if(c==='.'||c==='R'){ ctx.fillStyle='rgba(0,0,0,0.08)';
    for(let i=0;i<3;i++) ctx.fillRect(px+8+((hsh*13+i*19)%44),py+10+((hsh*7+i*23)%42),3,7); }
  if(c==='F'){ for(let i=0;i<3;i++){ const tx=px+14+i*18,ty=py+44-((hsh+i)%3)*6;
      ctx.fillStyle='#5a4632'; ctx.fillRect(tx-2,ty,4,10);
      ctx.fillStyle=i?'#2e6335':'#38703e'; ctx.beginPath();
      ctx.moveTo(tx,ty-30); ctx.lineTo(tx-12,ty+2); ctx.lineTo(tx+12,ty+2); ctx.closePath(); ctx.fill(); } }
  if(c==='H'){ ctx.fillStyle='rgba(0,0,0,0.16)'; ctx.beginPath();
    ctx.moveTo(px+6,py+52); ctx.lineTo(px+32,py+14); ctx.lineTo(px+58,py+52); ctx.closePath(); ctx.fill();
    ctx.fillStyle='#e8ddc4'; ctx.beginPath(); ctx.moveTo(px+24,py+26); ctx.lineTo(px+32,py+14);
    ctx.lineTo(px+40,py+26); ctx.lineTo(px+32,py+31); ctx.closePath(); ctx.fill(); }
  if(c==='~'){ ctx.strokeStyle='rgba(255,255,255,0.5)'; ctx.lineWidth=2;
    for(let i=0;i<2;i++){ ctx.beginPath(); const wy=py+20+i*22;
      for(let s=0;s<=4;s++) ctx.lineTo(px+6+s*13,wy+((s+hsh)%2?4:-4)); ctx.stroke(); } }
  if(c==='='){ ctx.fillStyle='#7c5233'; for(let i=0;i<4;i++) ctx.fillRect(px+3,py+6+i*15,TILE-6,9);
    ctx.fillStyle='#5f3d24'; ctx.fillRect(px+2,py+2,5,TILE-4); ctx.fillRect(px+TILE-7,py+2,5,TILE-4); }
  if(c==='S'){ ctx.fillStyle='#efe6c8'; ctx.fillRect(px+14,py+16,36,36);
    ctx.fillStyle='#b8a86e'; ctx.beginPath(); ctx.moveTo(px+8,py+18); ctx.lineTo(px+32,py+4);
    ctx.lineTo(px+56,py+18); ctx.closePath(); ctx.fill();
    ctx.fillStyle='#4db6d6'; ctx.beginPath(); ctx.arc(px+32,py+34,8,0,7); ctx.fill();
    text('S',px+32,py+35,13,'#fff','center',true); }
  if(c==='P'){ const g=ctx.createLinearGradient(px,py,px+TILE,py+TILE);
    g.addColorStop(0,'rgba(255,120,200,0.55)'); g.addColorStop(.5,'rgba(140,220,255,0.65)');
    g.addColorStop(1,'rgba(255,230,140,0.55)'); ctx.fillStyle=g; ctx.fillRect(px+3,py+3,TILE-6,TILE-6);
    ctx.fillStyle='rgba(255,255,255,0.9)'; ctx.beginPath();
    ctx.moveTo(px+32,py+10); ctx.lineTo(px+46,py+44); ctx.lineTo(px+18,py+44); ctx.closePath(); ctx.fill();
    ctx.fillStyle='#7cc9dd'; ctx.beginPath(); ctx.moveTo(px+32,py+18); ctx.lineTo(px+41,py+40);
    ctx.lineTo(px+23,py+40); ctx.closePath(); ctx.fill(); }
  if(c==='#'){ ctx.fillStyle='#83838f'; ctx.beginPath(); ctx.moveTo(px+8,py+54);
    ctx.lineTo(px+20,py+18); ctx.lineTo(px+40,py+10); ctx.lineTo(px+56,py+54); ctx.closePath(); ctx.fill();
    ctx.fillStyle='rgba(255,255,255,0.25)'; ctx.beginPath(); ctx.moveTo(px+20,py+18);
    ctx.lineTo(px+40,py+10); ctx.lineTo(px+34,py+34); ctx.closePath(); ctx.fill(); }
  ctx.strokeStyle='rgba(20,30,20,0.18)'; ctx.lineWidth=1; ctx.strokeRect(px+.5,py+.5,TILE-1,TILE-1);
}
function drawUnit(u){
  const [px,py]=tileXY(u.x,u.y); const cx=px+TILE/2, cy=py+TILE/2+4;
  const bob=Math.sin((G.anim+u.x*7+u.y*13)/14)*1.6;
  const done=u.side==='hero'&&u.acted;
  ctx.save(); if(done) ctx.globalAlpha=0.55;
  // shadow + team ring
  ctx.fillStyle='rgba(0,0,0,0.28)'; ctx.beginPath(); ctx.ellipse(cx,py+56,17,5,0,0,7); ctx.fill();
  ctx.strokeStyle=u.side==='hero'?'#ffd75e':'#ff5a5a'; ctx.lineWidth=3;
  ctx.beginPath(); ctx.ellipse(cx,py+56,18,6,0,0,7); ctx.stroke();
  const f=u.face, col=u.flash>0?'#ffffff':u.col, acc=u.accent;
  ctx.translate(cx,cy+bob); ctx.scale(f,1);
  const kind=u.kind;
  // legs / mount
  if(kind==='rider'||kind==='hound'){
    ctx.fillStyle=col; ctx.beginPath(); ctx.ellipse(0,8,20,10,0,0,7); ctx.fill();
    ctx.fillRect(-16,12,5,14); ctx.fillRect(10,12,5,14); ctx.fillRect(-6,13,5,13); ctx.fillRect(2,13,5,13);
    ctx.beginPath(); ctx.ellipse(20,0,9,7,-0.5,0,7); ctx.fill(); // head
    ctx.fillStyle=acc; ctx.fillRect(24,-8,4,7);
    if(kind==='rider'){ ctx.fillStyle='#f2c99a'; ctx.beginPath(); ctx.arc(-2,-14,7,0,7); ctx.fill();
      ctx.fillStyle=col; ctx.fillRect(-8,-9,12,16); ctx.strokeStyle=acc; ctx.lineWidth=3;
      ctx.beginPath(); ctx.moveTo(4,-6); ctx.lineTo(24,-20); ctx.stroke(); }
    else { ctx.fillStyle='#ff6b6b'; ctx.beginPath(); ctx.arc(22,-2,2.4,0,7); ctx.fill(); }
  } else {
    ctx.fillStyle='rgba(0,0,0,0.35)'; ctx.fillRect(-9,12,7,15); ctx.fillRect(3,12,7,15);
    // torso / robe
    ctx.fillStyle=col; ctx.beginPath(); ctx.moveTo(-11,16); ctx.lineTo(-8,-10);
    ctx.lineTo(8,-10); ctx.lineTo(11,16); ctx.closePath(); ctx.fill();
    ctx.fillStyle=acc; ctx.fillRect(-8,-2,16,4);
    // head
    ctx.fillStyle=(u.side==='foe')?'#cbb79a':'#f2c99a';
    ctx.beginPath(); ctx.arc(0,-17,8,0,7); ctx.fill();
    if(u.side==='foe'){ ctx.fillStyle='#ff3b3b';
      ctx.beginPath(); ctx.arc(3,-17,1.8,0,7); ctx.arc(-3,-17,1.8,0,7); ctx.fill(); }
    // class gear
    ctx.strokeStyle=acc; ctx.fillStyle=acc; ctx.lineWidth=3;
    if(kind==='blade'){ ctx.beginPath(); ctx.moveTo(9,-4); ctx.lineTo(24,-20); ctx.stroke();
      ctx.fillStyle='#c7d2e0'; ctx.fillRect(-20,-12,11,20); ctx.fillStyle=acc; ctx.fillRect(-17,-8,5,12); }
    if(kind==='lancer'){ ctx.beginPath(); ctx.moveTo(6,14); ctx.lineTo(16,-30); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(16,-30); ctx.lineTo(11,-20); ctx.lineTo(20,-21); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.arc(0,-24,8,Math.PI,0); ctx.fill(); }
    if(kind==='archer'){ ctx.beginPath(); ctx.arc(14,-6,15,-1.2,1.2); ctx.stroke();
      ctx.lineWidth=1.4; ctx.beginPath(); ctx.moveTo(19,-19); ctx.lineTo(19,7); ctx.stroke();
      ctx.fillStyle='#3f7a44'; ctx.beginPath(); ctx.moveTo(-9,-20); ctx.lineTo(0,-30); ctx.lineTo(9,-20); ctx.closePath(); ctx.fill(); }
    if(kind==='mage'||kind==='cultist'){ ctx.beginPath(); ctx.moveTo(-11,-20); ctx.lineTo(2,-38);
      ctx.lineTo(11,-20); ctx.closePath(); ctx.fill();
      ctx.strokeStyle='#7c5233'; ctx.beginPath(); ctx.moveTo(12,14); ctx.lineTo(12,-24); ctx.stroke();
      ctx.fillStyle='#ffb35c'; ctx.beginPath(); ctx.arc(12,-28,5,0,7); ctx.fill(); }
    if(kind==='cleric'){ ctx.strokeStyle='#7c5233'; ctx.beginPath(); ctx.moveTo(12,14); ctx.lineTo(12,-22); ctx.stroke();
      ctx.fillStyle='#4db6d6'; ctx.beginPath(); ctx.arc(12,-26,6,0,7); ctx.fill();
      ctx.fillStyle='#fff'; ctx.fillRect(-2,-30,4,9); ctx.fillRect(-4,-27,8,3); }
    if(kind==='shade'||kind==='wraith'){ ctx.fillStyle=col; ctx.beginPath();
      ctx.moveTo(-10,-14); ctx.quadraticCurveTo(0,-34,10,-14); ctx.lineTo(6,-8); ctx.lineTo(-6,-8);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle='#e8e8f2'; ctx.beginPath(); ctx.moveTo(9,-2); ctx.lineTo(21,-12); ctx.stroke(); }
    if(kind==='aegis'||kind==='sentinel'){ ctx.fillStyle='#aeb6c2'; ctx.fillRect(-4,-16,20,32);
      ctx.fillStyle=acc; ctx.fillRect(2,-10,8,20);
      ctx.beginPath(); ctx.arc(0,-24,8,Math.PI,0); ctx.fill(); }
    if(kind==='husk'){ ctx.strokeStyle='#5a4632'; ctx.beginPath(); ctx.moveTo(9,-2); ctx.lineTo(20,8); ctx.stroke();
      ctx.fillStyle='#8a7a5a'; ctx.fillRect(-9,-26,18,6); }
    if(kind==='brute'){ ctx.fillStyle=col; ctx.beginPath(); ctx.ellipse(0,0,16,17,0,0,7); ctx.fill();
      ctx.strokeStyle='#5a4632'; ctx.lineWidth=5; ctx.beginPath(); ctx.moveTo(12,-6); ctx.lineTo(24,-24); ctx.stroke();
      ctx.fillStyle='#cbb79a'; ctx.beginPath(); ctx.arc(0,-20,7,0,7); ctx.fill(); }
    if(kind==='spitter'){ ctx.fillStyle=col; ctx.beginPath(); ctx.ellipse(0,4,14,13,0,0,7); ctx.fill();
      ctx.fillStyle='#d6f2a8'; ctx.beginPath(); ctx.arc(12,-8,6,0,7); ctx.fill();
      ctx.fillStyle='#6a9a3f'; for(let i=0;i<4;i++){ctx.beginPath();ctx.arc(-8+i*6,-12,3.4,0,7);ctx.fill();} }
    if(kind==='tyrant'){ ctx.fillStyle=col; ctx.beginPath(); ctx.moveTo(-16,18); ctx.lineTo(-12,-16);
      ctx.lineTo(12,-16); ctx.lineTo(16,18); ctx.closePath(); ctx.fill();
      const g=ctx.createLinearGradient(-14,-40,14,0); g.addColorStop(0,'#ff78c8');
      g.addColorStop(.5,'#8fd8e8'); g.addColorStop(1,'#ffe68c'); ctx.fillStyle=g;
      ctx.beginPath(); ctx.moveTo(0,-44); ctx.lineTo(13,-14); ctx.lineTo(-13,-14); ctx.closePath(); ctx.fill();
      ctx.strokeStyle=acc; ctx.lineWidth=4; ctx.beginPath(); ctx.moveTo(14,16); ctx.lineTo(14,-30); ctx.stroke();
      ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(14,-34,6,0,7); ctx.fill(); }
  }
  ctx.restore();
  // hp bar + status pips
  const bw=44; ctx.fillStyle='rgba(0,0,0,0.55)'; ctx.fillRect(cx-bw/2,py+2,bw,7);
  ctx.fillStyle=u.hp/u.maxhp>0.35?'#57d977':'#ff5a5a';
  ctx.fillRect(cx-bw/2+1,py+3,(bw-2)*clamp(u.hp/u.maxhp,0,1),5);
  text(u.hp+'',cx,py+6,9,'#fff','center',true);
  const sts=Object.keys(u.status).filter(k=>u.status[k]>0);
  sts.forEach((s,i)=>{ ctx.fillStyle={burn:'#ffb35c',poison:'#a8e063',stun:'#c9b8ff',
    shield:'#8fd8e8',wall:'#ffd75e',rally:'#ff9a5c'}[s]||'#fff';
    ctx.beginPath(); ctx.arc(px+10+i*11,py+16,4.4,0,7); ctx.fill(); });
  if(u.boss) text('BOSS',cx,py-6,10,'#ffd75e','center',true);
}
function drawBoard(){
  // frame
  ctx.fillStyle='#141b38'; rr(BX-8,BY-8,COLS*TILE+16,ROWS*TILE+16,12); ctx.fill();
  for(let y=0;y<ROWS;y++) for(let x=0;x<COLS;x++) drawTile(x,y);
  // boss blast telegraph
  if(G.blast){ for(let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++){
    const [px,py]=tileXY(G.blast.x+dx,G.blast.y+dy);
    ctx.fillStyle='rgba(255,40,40,0.4)'; ctx.fillRect(px,py,TILE,TILE);
    ctx.strokeStyle='#ff3b3b'; ctx.strokeRect(px+2,py+2,TILE-4,TILE-4); }
    const [px,py]=tileXY(G.blast.x,G.blast.y);
    ctx.fillStyle='rgba(120,0,0,0.92)'; rr(px-28,py-24,120,19,6); ctx.fill();
    text('BLAST NEXT TURN',px+32,py-14,11,'#ffd7d7','center',true); }
  // selected: move range (blue) + attack reach (red edge)
  if(G.sel&&G.reach){ const atk=attackTiles(G.sel);
    atk.forEach(k=>{ if(G.reach[k]!==undefined) return; const [x,y]=k.split(',').map(Number);
      const [px,py]=tileXY(x,y); ctx.fillStyle='rgba(255,70,70,0.20)'; ctx.fillRect(px,py,TILE,TILE); });
    for(const k in G.reach){ const [x,y]=k.split(',').map(Number); const [px,py]=tileXY(x,y);
      ctx.fillStyle='rgba(70,150,255,0.42)'; ctx.fillRect(px+2,py+2,TILE-4,TILE-4);
      ctx.strokeStyle='rgba(160,210,255,0.9)'; ctx.strokeRect(px+2,py+2,TILE-4,TILE-4); }
    const [sx,sy]=tileXY(G.sel.x,G.sel.y);
    ctx.strokeStyle='#ffd75e'; ctx.lineWidth=4; ctx.strokeRect(sx+3,sy+3,TILE-6,TILE-6); ctx.lineWidth=1;
  }
  // enemy intent arrows
  if(G.phase==='player'&&!G.over) (G.intents||[]).forEach((it,ii)=>{
    const [x1,y1]=tileXY(it.foe.x,it.foe.y), [x2,y2]=tileXY(it.target.x,it.target.y);
    const ax=x1+32,ay=y1+32,bx=x2+32,by=y2+32;
    ctx.strokeStyle=it.lethal?'rgba(255,30,30,0.95)':'rgba(255,90,90,0.65)';
    ctx.lineWidth=it.lethal?4:2.5; ctx.setLineDash([7,5]);
    ctx.beginPath(); ctx.moveTo(ax,ay); ctx.lineTo(bx,by); ctx.stroke(); ctx.setLineDash([]);
    const ang=Math.atan2(by-ay,bx-ax); ctx.fillStyle='#ff5a5a'; ctx.beginPath();
    ctx.moveTo(bx,by); ctx.lineTo(bx-13*Math.cos(ang-0.42),by-13*Math.sin(ang-0.42));
    ctx.lineTo(bx-13*Math.cos(ang+0.42),by-13*Math.sin(ang+0.42)); ctx.closePath(); ctx.fill();
    const loff=(ii%3-1)*34, loffY=-46-Math.floor(ii/3)*19;
    ctx.fillStyle='rgba(120,0,0,0.88)'; rr(bx+loff-17,by+loffY,34,17,5); ctx.fill();
    text('-'+it.dmg+(it.lethal?' KO':''),bx+loff,by+loffY+9,11,'#ffd7d7','center',true);
    ctx.lineWidth=1;
  });
  // cursor
  const [cxp,cyp]=tileXY(G.cursor.x,G.cursor.y);
  ctx.strokeStyle='rgba(255,255,255,0.75)'; ctx.lineWidth=2;
  ctx.strokeRect(cxp+6,cyp+6,TILE-12,TILE-12); ctx.lineWidth=1;
  // units sorted by y
  G.units.filter(u=>u.hp>0).sort((a,b)=>a.y-b.y).forEach(drawUnit);
  // effects
  for(const e of G.effects){ e.t++;
    if(e.type==='beam'){ const [x1,y1]=tileXY(e.x1,e.y1),[x2,y2]=tileXY(e.x2,e.y2);
      ctx.strokeStyle='rgba(160,240,255,'+(1-e.t/26)+')'; ctx.lineWidth=5;
      ctx.beginPath(); ctx.moveTo(x1+32,y1+26); ctx.lineTo(x2+32,y2+26); ctx.stroke(); ctx.lineWidth=1; }
    if(e.type==='slash'){ const [px,py]=tileXY(e.x,e.y);
      ctx.strokeStyle='rgba(255,255,255,'+(1-e.t/16)+')'; ctx.lineWidth=4;
      ctx.beginPath(); ctx.moveTo(px+12,py+12); ctx.lineTo(px+52,py+52); ctx.stroke(); ctx.lineWidth=1; }
    if(e.type==='blast'){ const [px,py]=tileXY(e.x,e.y);
      ctx.fillStyle='rgba(255,150,60,'+(0.55-e.t/60)+')';
      ctx.beginPath(); ctx.arc(px+32,py+32,20+e.t*3.4,0,7); ctx.fill(); }
  }
  G.effects=G.effects.filter(e=>e.t<30);
  for(const fl of G.floaters){ fl.t++; const [px,py]=tileXY(fl.x,fl.y);
    ctx.globalAlpha=clamp(1-fl.t/55,0,1); text(fl.text,px+32,py-2-fl.t*0.7,15,fl.col,'center',true);
    ctx.globalAlpha=1; }
  G.floaters=G.floaters.filter(f=>f.t<55);
}
function panelBox(x,y,w,h,title){
  ctx.fillStyle='rgba(18,24,52,0.94)'; rr(x,y,w,h,12); ctx.fill();
  ctx.strokeStyle='rgba(143,216,232,0.45)'; ctx.stroke();
  if(title) text(title,x+16,y+19,15,'#8fd8e8','left',true);
}
function drawTop(){
  ctx.fillStyle='#0d1330'; ctx.fillRect(0,0,W,84);
  text('PRISM WARDENS',24,26,27,'#ffd75e','left',true);
  const m=G.mission>=0?MISSIONS[G.mission].name:(G.mode==='endless'?'Endless waves':'Skirmish');
  text(m+'   ·   Turn '+G.turn+(G.turnLimit?' / survive '+G.turnLimit:'')+
       '   ·   '+(G.phase==='player'?'YOUR PHASE':'ENEMY PHASE'),
       24,58,16,G.phase==='player'?'#bfe3ff':'#ff9a9a','left',true);
  text('Objective: '+G.objText,430,26,15,'#e8ecff','left',true);
  // turn order bar by speed
  text('TURN ORDER',430,52,11,'#8fa3d9','left',true);
  const order=G.units.filter(u=>u.hp>0).sort((a,b)=>b.spd-a.spd).slice(0,14);
  order.forEach((u,i)=>{ const x=512+i*40;
    ctx.fillStyle=u.side==='hero'?'#274b8f':'#7a2a2a'; rr(x,40,36,30,7); ctx.fill();
    ctx.strokeStyle=(G.sel===u)?'#ffd75e':'rgba(255,255,255,0.25)'; ctx.stroke();
    ctx.fillStyle=u.col; ctx.beginPath(); ctx.arc(x+18,52,8,0,7); ctx.fill();
    text(u.name.slice(0,4),x+18,66,8.5,'#fff','center',true); });
  text('Foes left: '+foes().length+'   Wardens: '+heroes().length,1050,26,15,'#e8ecff','left',true);
}
function unitCard(u,x,y,w){
  const cls=u.side==='hero'?CLASSES[u.kind].name:ENEMIES[u.kind].name;
  text(u.name+'  ·  '+cls+'  Lv'+u.lv,x,y,19,'#fff','left',true);
  text('HP '+u.hp+'/'+u.maxhp+'   ATK '+u.atk+(u.magic?' (magic)':'')+'   DEF '+u.def+
       '   SPD '+u.spd+'   MOV '+u.mov+'   RNG '+u.rng[0]+'-'+u.rng[1],x,y+24,14,'#c9d6ff');
  const t=terr(u.x,u.y);
  text('On: '+t.name+(t.def?'  +'+t.def+' DEF':'')+(t.avo?'  +'+t.avo+' avoid':'')+
       (t.prism?'  — attacks REFRACT':'')+(t.heal?'  — heals '+t.heal+'/turn':'')+
       (t.hill?'  — +range/+hit':''),x,y+46,13.5,'#a8e6c9');
  const sts=Object.keys(u.status).filter(k=>u.status[k]>0);
  if(sts.length) text('Status: '+sts.map(s=>s+' '+u.status[s]).join(' · '),x,y+66,13,'#ffd7a8');
}
function drawPanel(){
  panelBox(PX,96,444,576,'');
  let y=124;
  const focus=G.forecast?G.forecast.att:(G.sel||unitAt(G.cursor.x,G.cursor.y));
  if(focus){ unitCard(focus,PX+18,y,408); y+=92; }
  else { text('Select a warden (gold ring)',PX+18,y+8,16,'#c9d6ff'); y+=52; }
  if(G.forecast){ const f=G.forecast;
    ctx.fillStyle='rgba(122,42,42,0.55)'; rr(PX+14,y-6,416,104,10); ctx.fill();
    ctx.strokeStyle='#ff8a8a'; ctx.stroke();
    text('FORECAST  '+f.att.name+'  →  '+f.def.name,PX+28,y+14,16,'#ffd7d7','left',true);
    text('Damage '+f.fc.dmg+(f.fc.lethal?'  (KO!)':'')+'    Hit '+f.fc.hit+'%    Crit '+f.fc.crit+'%',
         PX+28,y+40,16,'#fff','left',true);
    text(f.fc.counter?('Counter: '+f.fc.counter.dmg+' dmg at '+f.fc.counter.hit+'%')
                     :'No counterattack',PX+28,y+64,14.5,'#ffc9c9');
    text('Click the foe again / press Enter to strike · Esc cancels',PX+28,y+86,12.5,'#e8b8b8');
    y+=116;
  } else if(G.sel&&G.sel.side==='hero'&&!G.sel.acted){
    const u=G.sel;
    text('Blue = move range · red tint = attack reach',PX+18,y+4,13.5,'#9fc6ff'); y+=28;
    text('Click a blue tile to move, a foe in reach to forecast,',PX+18,y,13.5,'#c9d6ff'); y+=20;
    text('or use an ability:',PX+18,y,13.5,'#c9d6ff'); y+=26;
    CLASSES[u.kind].ab.forEach((ab,i)=>{ const ready=u.cd[i]===0;
      ctx.fillStyle=ready?'#274b8f':'#2a3049'; rr(PX+14,y-13,416,34,8); ctx.fill();
      ctx.strokeStyle=G.ability===i?'#ffd75e':'rgba(255,255,255,0.2)'; ctx.stroke();
      text((i+1)+'  '+ab.n+(ready?'':'  (cd '+u.cd[i]+')')+' — '+ab.d,PX+26,y+4,14,
           ready?'#fff':'#8fa3d9','left',true); y+=42; });
    text('Wait (Space) ends this warden\'s turn',PX+18,y+2,13,'#8fa3d9'); y+=28;
  }
  // enemy intent list + warden status fill the panel with live information
  const iy=Math.max(y+8,352);
  text('ENEMY INTENT — NEXT PHASE',PX+18,iy,12,'#ff9a9a','left',true);
  if(!(G.intents||[]).length) text('No foe can reach a warden next phase.',PX+18,iy+20,13,'#a8e6c9');
  (G.intents||[]).slice(0,4).forEach((it,i)=>{
    text(it.foe.name+'  →  '+it.target.name+'   -'+it.dmg+(it.lethal?'  KO!':''),PX+18,iy+20+i*19,13.5,
         it.lethal?'#ff8a8a':'#ffc9c9','left',it.lethal); });
  // terrain legend + log
  const ly=470;
  text('TERRAIN',PX+18,ly,12,'#8fa3d9','left',true);
  const leg=[['F','Forest +2DEF +20avo'],['H','Hill +range'],['P','Prism refracts'],['S','Shrine heals'],['~','River blocks']];
  leg.forEach((L,i)=>{ const x=PX+18+(i%2)*216, yy=ly+22+Math.floor(i/2)*21;
    ctx.fillStyle=TERRAIN[L[0]].col; ctx.fillRect(x,yy-8,16,16);
    text(L[1],x+22,yy,12.5,'#c9d6ff'); });
  text('BATTLE LOG',PX+18,556,12,'#8fa3d9','left',true);
  G.log.slice(0,5).forEach((s,i)=>text(s.length>58?s.slice(0,57)+'…':s,PX+18,578+i*19,12.5,'#aebadd'));
}
function drawBottom(){
  ctx.fillStyle='#0d1330'; ctx.fillRect(0,684,W,116);
  const steps=['1 CLICK a warden','2 MOVE on blue tiles','3 FORECAST, then strike','4 END TURN — red arrows = enemy intent'];
  steps.forEach((s,i)=>{ const x=24+i*300;
    ctx.fillStyle='#1b2650'; rr(x,696,284,40,9); ctx.fill();
    ctx.strokeStyle='rgba(143,216,232,0.4)'; ctx.stroke();
    text(s,x+142,716,14.5,'#e8ecff','center',true); });
  text('Mouse: select / move / attack    Tab: next warden    1-2: abilities    Space: wait    E: end turn    M: campaign map    H: help    R: restart',
       24,758,14,'#8fa3d9');
  // end turn button
  const ready=G.phase==='player'&&!G.over;
  ctx.fillStyle=ready?'#c75146':'#3a3f55'; rr(1080,744,176,44,10); ctx.fill();
  text('END TURN  (E)',1168,766,17,'#fff','center',true);
}
function drawTitle(){
  drawBoard(); drawTop(); drawPanel(); drawBottom();
  ctx.fillStyle='rgba(8,12,34,0.62)'; ctx.fillRect(0,84,800,600);
  text('PRISM',400,196,86,'#ffd75e','center',true);
  text('WARDENS',400,272,86,'#8fd8e8','center',true);
  text('Turn-based tactics where every enemy shows its next strike in red.',400,330,19,'#e8ecff','center');
  text('Stand on prism light and your attack refracts into a second foe.',400,358,19,'#e8ecff','center');
  const rows=['6 campaign missions · rout / seize / survive / boss',
    '8 warden classes × 2 abilities · 7 enemy kinds + the Prism Tyrant',
    'Terrain, hills, forests, shrines · forecast · counters · flanking',
    'Skirmish, endless waves and a daily seed'];
  rows.forEach((r,i)=>text(r,400,404+i*30,16.5,'#bfe3ff','center'));
  ctx.fillStyle='#c75146'; rr(300,540,200,54,12); ctx.fill();
  text('ENTER  ▶  PLAY',400,567,20,'#fff','center',true);
  text('M = campaign map · S = skirmish · D = daily seed · N = endless',400,626,14,'#8fa3d9','center');
}
function drawMap(){
  ctx.fillStyle='#0d1330'; ctx.fillRect(0,0,W,H);
  text('CAMPAIGN — THE BENT-LIGHT WAR',44,52,32,'#ffd75e','left',true);
  text('Win a mission to unlock the next. Wardens keep XP and levels between maps.',44,86,16,'#bfe3ff');
  MISSIONS.forEach((m,i)=>{ const x=44+(i%3)*412, y=120+Math.floor(i/3)*218;
    const open=i<unlocked;
    ctx.fillStyle=open?'#1b2650':'#151a30'; rr(x,y,388,192,14); ctx.fill();
    ctx.strokeStyle=open?'#8fd8e8':'#3a4060'; ctx.lineWidth=2; ctx.stroke(); ctx.lineWidth=1;
    // mini map
    m.map.forEach((row,ry)=>{ for(let rx=0;rx<12;rx++){
      ctx.fillStyle=TERRAIN[row[rx]].col; ctx.fillRect(x+18+rx*13,y+52+ry*13,12,12); } });
    text(open?m.name:m.name+'  (locked)',x+18,y+28,17,open?'#fff':'#7a84a8','left',true);
    text(m.objText,x+188,y+66,13,'#ffd75e');
    const words=m.brief.split(' '); let line='',ly=y+92;
    words.forEach(wd=>{ if((line+' '+wd).length>30){ text(line,x+188,ly,12.5,'#c9d6ff'); ly+=18; line=wd; }
      else line=line?line+' '+wd:wd; });
    if(line) text(line,x+188,ly,12.5,'#c9d6ff');
    text(open?'Click / press '+(i+1)+' to play':'Clear the previous mission',x+188,y+168,12.5,'#8fa3d9');
  });
  // roster strip
  text('YOUR WARDENS',44,578,15,'#8fd8e8','left',true);
  HEROES.forEach((h,i)=>{ const x=44+i*152, c=CLASSES[h.cls];
    ctx.fillStyle='#1b2650'; rr(x,596,140,118,10); ctx.fill();
    ctx.strokeStyle='rgba(255,255,255,0.2)'; ctx.stroke();
    ctx.fillStyle=c.col; ctx.beginPath(); ctx.arc(x+70,632,20,0,7); ctx.fill();
    ctx.fillStyle=c.accent; ctx.beginPath(); ctx.arc(x+70,632,9,0,7); ctx.fill();
    text(h.name+' Lv'+roster[h.id].lv,x+70,664,14,'#fff','center',true);
    text(c.name,x+70,684,12,'#bfe3ff','center');
    text('MOV '+c.mov+' · RNG '+c.rng[0]+'-'+c.rng[1],x+70,702,11,'#8fa3d9','center'); });
  text('Esc = back · S = skirmish · D = daily seed · N = endless waves',44,752,14,'#8fa3d9');
}
function drawHelp(){
  drawBoard(); drawTop(); drawPanel(); drawBottom();
  ctx.fillStyle='rgba(8,12,34,0.88)'; rr(190,120,900,540,16); ctx.fill();
  ctx.strokeStyle='#8fd8e8'; ctx.stroke();
  text('HOW TO PLAY',640,162,32,'#ffd75e','center',true);
  const lines=[
   'Each turn, every warden may move (blue tiles) and take one action.',
   'Click a foe in reach to see the forecast — damage, hit %, crit %, counter —',
   'then click again to strike. Archers and mages strike at range; hills extend it.',
   '',
   'RED ARROWS are enemy intent: exactly who each foe will hit next phase,',
   'and for how much. Move out of lethal lines, bait with your Aegis, stun, or kill first.',
   '',
   'PRISM TILES (rainbow) refract your attack into the nearest second foe for half damage.',
   'Forest: +2 DEF, +20 avoid.  Hill: +range, +hit.  Shrine: heals, and seizes mission 2.',
   'Flanking (ally beside the target): +2 damage, +10 crit. Status: burn, poison, stun, shield.',
   '',
   'Abilities (keys 1-2) have cooldowns. XP levels wardens up across the campaign.',
   'Objectives end the map: rout, seize the shrine, survive, or fell the Prism Tyrant —',
   'whose 3x3 prism blast is marked in red a full turn before it detonates.',
   '',
   'Keys: Tab next warden · Space wait · E end turn · M map · R restart · Esc cancel/back'];
  lines.forEach((l,i)=>text(l,640,206+i*26,16,'#e8ecff','center'));
}
function drawEnd(){
  drawBoard(); drawTop(); drawPanel(); drawBottom();
  ctx.fillStyle='rgba(8,12,34,0.72)'; ctx.fillRect(0,84,800,600);
  const winG=G.over==='victory';
  text(winG?'VICTORY':'DEFEAT',400,250,76,winG?'#ffd75e':'#ff8a8a','center',true);
  text(winG?'The light bends your way, Warden.':'The prism dims… but the wardens will return.',
       400,316,19,'#e8ecff','center');
  text('Turns: '+G.turn+'   Wardens standing: '+heroes().length+'/'+G.units.filter(u=>u.side==='hero').length+
       '   Foes felled: '+G.units.filter(u=>u.side==='foe'&&u.hp<=0).length,400,362,16,'#bfe3ff','center');
  heroes().forEach((h,i)=>text(h.name+'  Lv'+(h.heroId?roster[h.heroId].lv:h.lv)+'  HP '+h.hp+'/'+h.maxhp,
    400,404+i*26,15,'#c9d6ff','center'));
  ctx.fillStyle='#c75146'; rr(270,560,260,52,12); ctx.fill();
  text(winG&&G.mission>=0&&G.mission<5?'ENTER ▶ NEXT MISSION':'ENTER ▶ CAMPAIGN MAP',400,586,17,'#fff','center',true);
  text('R = replay this map',400,640,14,'#8fa3d9','center');
}
function draw(){
  ctx.save();
  if(G.shake>0){ ctx.translate((rnd()-0.5)*G.shake,(rnd()-0.5)*G.shake); G.shake*=0.85; if(G.shake<0.4)G.shake=0; }
  ctx.fillStyle='#0b1026'; ctx.fillRect(-10,-10,W+20,H+20);
  if(G.screen==='title') drawTitle();
  else if(G.screen==='map') drawMap();
  else if(G.screen==='help') drawHelp();
  else if(G.over) drawEnd();
  else { drawBoard(); drawTop(); drawPanel(); drawBottom(); }
  ctx.restore();
  G.anim++; G.units.forEach(u=>{ if(u.flash>0)u.flash--; });
  requestAnimationFrame(draw);
}
// ---------- input ----------
function selectUnit(u){ G.sel=u; G.reach=u.acted?null:reachable(u); G.forecast=null; G.ability=null;
  G.cursor={x:u.x,y:u.y}; sfx.select(); }
function clickTile(x,y){
  if(G.screen!=='play'||G.over||G.phase!=='player') return;
  G.cursor={x,y}; const clicked=unitAt(x,y);
  // confirm forecast
  if(G.forecast&&clicked===G.forecast.def){ const a=G.forecast.att; G.forecast=null;
    playerAttack(a,clicked); return; }
  // ability targeting
  if(G.sel&&G.ability!==null){ const u=G.sel, ab=CLASSES[u.kind].ab[G.ability];
    if(ab.type==='heal'&&clicked&&clicked.side==='hero'&&dist(u,clicked)<=3){ useAbility(u,G.ability,clicked); return; }
    if((ab.type==='shot'||ab.type==='pierce')&&clicked&&clicked.side==='foe'&&canHitFrom(u,u.x,u.y,clicked)){
      useAbility(u,G.ability,clicked); return; }
    if(ab.type==='volley'&&clicked&&clicked.side==='foe'&&dist(u,clicked)<=4){ useAbility(u,G.ability,clicked); return; }
    G.ability=null; return; }
  if(clicked&&clicked.side==='hero'){ selectUnit(clicked); return; }
  if(G.sel&&!G.sel.acted){
    if(clicked&&clicked.side==='foe'&&canHitFrom(G.sel,G.sel.x,G.sel.y,clicked)){
      G.forecast={att:G.sel,def:clicked,fc:forecast(G.sel,clicked)}; sfx.select(); return; }
    if(G.reach&&G.reach[key(x,y)]!==undefined&&!(x===G.sel.x&&y===G.sel.y)){
      G.sel.x=x; G.sel.y=y; G.sel.moved=true; sfx.move();
      G.reach=reachable(G.sel); // may still attack from new tile; move again only within remaining? keep simple: no second move
      G.reach={}; G.reach[key(x,y)]=0; computeIntents(); return; }
  }
  if(clicked) { G.sel=null; G.reach=null; G.forecast=null; }
}
cv.addEventListener('click',e=>{ const r=cv.getBoundingClientRect();
  const mx=(e.clientX-r.left)*W/r.width, my=(e.clientY-r.top)*H/r.height;
  if(G.screen==='map'){ MISSIONS.forEach((m,i)=>{ const x=44+(i%3)*412,y=120+Math.floor(i/3)*218;
      if(i<unlocked&&mx>x&&mx<x+388&&my>y&&my<y+192){ mode='campaign'; startMission(i); } }); return; }
  if(G.screen==='title'){ if(mx>300&&mx<500&&my>540&&my<594){ mode='campaign'; startMission(0); } return; }
  if(G.over){ if(mx>270&&mx<530&&my>560&&my<612) advance(); return; }
  if(mx>1080&&mx<1256&&my>744&&my<788){ endPlayerTurn(); return; }
  // ability buttons
  if(G.sel&&G.sel.side==='hero'&&!G.sel.acted&&!G.forecast&&mx>PX&&mx<PX+444){
    // buttons are drawn under unit card; approximate hit zones recomputed in drawPanel order
    let y=124+92+28+20+26; let hit=false;
    CLASSES[G.sel.kind].ab.forEach((ab,i)=>{ if(my>y-13&&my<y+21){ hit=true;
      if(G.sel.cd[i]===0) triggerAbility(i); } y+=42; });
    if(hit) return;
  }
  const tx=Math.floor((mx-BX)/TILE), ty=Math.floor((my-BY)/TILE);
  if(tx>=0&&ty>=0&&tx<COLS&&ty<ROWS) clickTile(tx,ty);
});
function triggerAbility(i){ const u=G.sel; if(!u||u.acted||u.cd[i]>0) return;
  const ab=CLASSES[u.kind].ab[i];
  if(['healall','shield','wall','rally','aoe'].includes(ab.type)) useAbility(u,i,null);
  else { G.ability=i; log('Choose a target for '+ab.n); } }
function advance(){ if(G.over==='victory'&&G.mission>=0&&G.mission<5){ startMission(G.mission+1); }
  else { G.screen='map'; G.over=null; } }
function nextWarden(){ const hs=heroes().filter(h=>!h.acted); if(!hs.length) return;
  const i=G.sel?hs.indexOf(G.sel):-1; selectUnit(hs[(i+1)%hs.length]); }
window.addEventListener('keydown',e=>{
  const k=e.key;
  if(k==='Tab'){ e.preventDefault(); if(G.screen==='play') nextWarden(); return; }
  if(G.screen==='title'){
    if(k==='Enter'){ mode='campaign'; startMission(0); }
    else if(k==='m'||k==='M') G.screen='map';
    else if(k==='s'||k==='S') startSkirmish(ri(1,999999),false);
    else if(k==='n'||k==='N') startSkirmish(ri(1,999999),true);
    else if(k==='d'||k==='D'){ const d=new Date(); startSkirmish(d.getFullYear()*10000+(d.getMonth()+1)*100+d.getDate(),false); }
    return; }
  if(G.screen==='map'){
    if(k==='Escape'){ startMission(0); G.screen='title'; }
    else if(k>='1'&&k<='6'&&Number(k)<=unlocked){ mode='campaign'; startMission(Number(k)-1); }
    else if(k==='s'||k==='S') startSkirmish(ri(1,999999),false);
    else if(k==='n'||k==='N') startSkirmish(ri(1,999999),true);
    else if(k==='d'||k==='D'){ const d=new Date(); startSkirmish(d.getFullYear()*10000+(d.getMonth()+1)*100+d.getDate(),false); }
    return; }
  if(G.screen==='help'){ G.screen='play'; return; }
  if(G.over){ if(k==='Enter') advance();
    else if(k==='r'||k==='R'){ if(G.mission>=0) startMission(G.mission); else startSkirmish(4242,G.mode==='endless'); }
    return; }
  if(k==='h'||k==='H'){ G.screen='help'; return; }
  if(k==='m'||k==='M'){ G.screen='map'; return; }
  if(k==='e'||k==='E'){ endPlayerTurn(); return; }
  if(k==='r'||k==='R'){ if(G.mission>=0) startMission(G.mission); else startSkirmish(4242,G.mode==='endless'); return; }
  if(k==='Escape'){ G.forecast=null; G.ability=null; G.sel=null; G.reach=null; return; }
  if(k==='Enter'&&G.forecast){ const a=G.forecast.att,d=G.forecast.def; G.forecast=null; playerAttack(a,d); return; }
  if(k===' '){ e.preventDefault(); if(G.sel&&!G.sel.acted){ log(G.sel.name+' waits'); afterAction(G.sel); } return; }
  if(k==='1'||k==='2'){ triggerAbility(Number(k)-1); return; }
  const dirs={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1],
              a:[-1,0],d:[1,0],w:[0,-1],s:[0,1]};
  if(dirs[k]){ G.cursor.x=clamp(G.cursor.x+dirs[k][0],0,COLS-1);
    G.cursor.y=clamp(G.cursor.y+dirs[k][1],0,ROWS-1); return; }
  if(k==='Enter'){ clickTile(G.cursor.x,G.cursor.y); }
});
// ---------- boot / screenshot presets (real game states) ----------
const q=new URLSearchParams(location.search); const shot=q.get('shot');
startMission(0); G.screen='title';
if(shot==='battle'){ startMission(1); // seize mission, archer selected, forecast open
  const archer=G.units.find(u=>u.kind==='archer'); archer.x=5; archer.y=4;
  const cult=G.units.find(u=>u.kind==='cultist');
  selectUnit(archer); G.forecast={att:archer,def:cult,fc:forecast(archer,cult)};
  G.turn=3; computeIntents(); }
if(shot==='boss'){ unlocked=6; startMission(5); G.turn=5;
  const mage=G.units.find(u=>u.kind==='mage'); mage.x=7; mage.y=3; // on prism tile
  const tyr=G.units.find(u=>u.boss); tyr.hp=52;
  const sent=G.units.find(u=>u.kind==='sentinel');
  G.blast={x:2,y:4,turn:4};
  selectUnit(mage); G.forecast={att:mage,def:sent,fc:forecast(mage,sent)};
  G.effects.push({type:'beam',x1:7,y1:3,x2:9,y2:4,t:2});
  log('Sol stands on prism light — his strike will refract into the Tyrant!'); computeIntents(); }
if(shot==='map'){ unlocked=6; startMission(0); G.screen='map'; }
if(shot==='title'){ startMission(0); G.screen='title';
  const blade=G.units[0]; selectUnit(blade); }
window.__tactics=()=>({screen:G.screen,mission:G.mission,turn:G.turn,phase:G.phase,
  heroes:heroes().length,foes:foes().length,over:G.over,
  sel:G.sel?G.sel.name:null,forecast:!!G.forecast,intents:(G.intents||[]).length,
  heroHp:heroes().map(h=>h.hp),foeHp:foes().map(f=>f.hp)});
requestAnimationFrame(draw);
