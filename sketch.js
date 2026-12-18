// 雙平面魂斗羅原型：Dual-Plane Run & Gun
// 創新點：1) 前景/背景雙平面切換射擊 2) 綠色子彈反制 + 子彈時間 3) 武器融合 4) 模擬心率情緒適應
// 操作：←→/AD 移動，↑↓/WS 瞄準，Z/K 跳躍(可二段)，X/J 射擊，C 切換平面，Space 反制/子彈時間，[ ] 調模擬心率，R 重開

const W = 960, H = 540;
const WORLD_W = 5400;
const FG_GROUND = 462, BG_GROUND = 338;

let state = "title"; // title, play, win, over
let camX = 0;
let player, bullets, eBullets, enemies, pickups, particles, floatTexts;
let score, frame, shake;
let hrSim = 86, hrAuto = 0; // simulated heart rate
let spawnIdx, boss, bossSpawned;

const SPAWNS = [
  {x:520,type:"runner",plane:0},{x:760,type:"turret",plane:0},{x:980,type:"sniper",plane:1},
  {x:1220,type:"runner",plane:0},{x:1420,type:"drone",plane:0},{x:1620,type:"sniper",plane:1},
  {x:1850,type:"turret",plane:0},{x:2050,type:"runner",plane:0},{x:2250,type:"drone",plane:1},
  {x:2500,type:"sniper",plane:1},{x:2720,type:"runner",plane:0},{x:2950,type:"turret",plane:0},
  {x:3200,type:"drone",plane:0},{x:3420,type:"sniper",plane:1},{x:3650,type:"runner",plane:0},
  {x:3900,type:"turret",plane:1},{x:4120,type:"drone",plane:0},{x:4350,type:"runner",plane:0},
  {x:4550,type:"sniper",plane:1}
];
const PICKUP_AT = [
  {x:650,kind:"S"},{x:1500,kind:"L"},{x:2400,kind:"S"},{x:3300,kind:"F"},{x:4200,kind:"L"}
];

function setup(){
  const c = createCanvas(W,H);
  c.elt.tabIndex = 0;   // let the canvas receive keyboard focus
  c.elt.focus();
  textFont("sans-serif");
  resetGame();
}
function resetGame(){
  player = {x:90,y:FG_GROUND-44,w:30,h:44,vx:0,vy:0,face:1,plane:0,hp:3,maxHp:3,
    invuln:0,jumps:0,fireCd:0,weapon:"N",fusion:"",bt:100,btSlow:0,dead:false};
  bullets=[]; eBullets=[]; enemies=[]; pickups=[]; particles=[]; floatTexts=[];
  score=0; frame=0; shake=0; spawnIdx=0; boss=null; bossSpawned=false; hrSim=86;
  for(const p of PICKUP_AT) pickups.push({x:p.x,y:(p.x%3===0?BG_GROUND:FG_GROUND)-52,kind:p.kind,taken:false,bob:random(6)});
  state="title";
}
function groundFor(plane){ return plane===0?FG_GROUND:BG_GROUND; }
function scaleFor(plane){ return plane===0?1:0.78; }

function draw(){
  background(135,206,235);
  if(state==="title"){ drawTitle(); return; }
  if(state==="win"||state==="over"){ drawWorld(); drawEnd(); return; }
  updateGame();
  drawWorld();
  drawHUD();
}

function updateGame(){
  frame++;
  // --- heart-rate simulation: rises near enemies, drifts back ---
  let near = enemies.some(e=>Math.abs(e.x-player.x)<260) || (boss&&Math.abs(boss.x-player.x)<420);
  hrAuto = near? 128 : 82;
  hrSim += (hrAuto-hrSim)*0.008;
  if(keyIsDown(219)) hrSim=max(55,hrSim-0.6); // [
  if(keyIsDown(221)) hrSim=min(165,hrSim+0.6); // ]
  const adrenaline = hrSim>118;         // high HR: faster, wider spread, enemies faster
  const focus = hrSim<80;               // low HR: laser sight + longer bullet-time
  const slow = player.btSlow>0 ? 0.32 : 1;
  if(player.btSlow>0) player.btSlow--;
  player.bt = min(100, player.bt + (focus?0.35:0.18));

  // --- player movement ---
  const spd = adrenaline?5.2:4.4;
  player.vx = 0;
  if(keyIsDown(LEFT_ARROW)||keyIsDown(65)){ player.vx=-spd; player.face=-1; }
  if(keyIsDown(RIGHT_ARROW)||keyIsDown(68)){ player.vx= spd; player.face= 1; }
  player.x = constrain(player.x+player.vx, 20, WORLD_W-40);
  player.vy += 0.65;
  player.y += player.vy;
  const g = groundFor(player.plane)-player.h*scaleFor(player.plane);
  if(player.y>=g){ player.y=g; player.vy=0; player.jumps=0; }
  if(player.invuln>0) player.invuln--;
  if(player.fireCd>0) player.fireCd--;

  // --- shooting ---
  if((keyIsDown(88)||keyIsDown(74)) && player.fireCd<=0) fire();
  // bullet-time hold
  if(keyIsDown(32) && player.bt>1 && player.btSlow<=0){ player.btSlow=2; player.bt-=0.7; }

  // --- spawns ---
  while(spawnIdx<SPAWNS.length && SPAWNS[spawnIdx].x < player.x+900){
    spawnEnemy(SPAWNS[spawnIdx]); spawnIdx++;
  }
  if(!bossSpawned && player.x>4700){ spawnBoss(); bossSpawned=true; addText(player.x+300,120,"⚠ BOSS 出現：切換平面攻擊核心！",color(255,60,60)); }

  // --- bullets ---
  for(const b of bullets){ b.x+=b.vx; b.y+=b.vy; b.life--; }
  bullets = bullets.filter(b=>b.life>0 && b.x>camX-80 && b.x<camX+W+160);
  for(const b of eBullets){ b.x+=b.vx*slow*(adrenaline?1.15:1); b.y+=b.vy*slow; b.life--; }
  eBullets = eBullets.filter(b=>b.life>0);

  // --- enemies ---
  for(const e of enemies) updateEnemy(e,slow,adrenaline);
  enemies = enemies.filter(e=>e.hp>0 && e.x>camX-300);
  if(boss) updateBoss(slow);

  // --- collisions: player bullets vs enemies/boss (same plane only) ---
  for(const b of bullets){
    for(const e of enemies){
      if(b.plane===e.plane && dist(b.x,b.y,e.x,e.y)<e.r+b.r){
        e.hp-=b.dmg; b.life=b.pierce?b.life:0; burst(b.x,b.y,color(255,200,60),5);
        if(e.hp<=0){ score+=e.score; burst(e.x,e.y,color(255,120,60),16); addText(e.x,e.y-30,"+"+e.score,color(255,240,150)); }
      }
    }
    if(boss && boss.hp>0 && b.plane===boss.plane && dist(b.x,b.y,boss.x,boss.y)<64){
      boss.hp-=b.dmg; b.life=b.pierce?b.life:0; burst(b.x,b.y,color(255,200,60),6);
      if(boss.hp<=0){ score+=2000; shake=18; burst(boss.x,boss.y,color(255,140,60),60); state="win"; }
    }
  }
  // enemy bullets vs player (same plane)
  for(const b of eBullets){
    if(b.plane===player.plane && player.invuln<=0 && dist(b.x,b.y,player.x+15,player.y+22)<20){
      hitPlayer(); b.life=0;
    }
  }
  // contact
  for(const e of enemies){
    if(e.plane===player.plane && player.invuln<=0 && dist(e.x,e.y,player.x+15,player.y+22)<e.r+16) hitPlayer();
  }
  // pickups
  for(const p of pickups){
    if(!p.taken && dist(p.x,p.y,player.x+15,player.y+20)<56){
      p.taken=true; gainWeapon(p.kind);
    }
  }
  for(const pt of particles){ pt.x+=pt.vx; pt.y+=pt.vy; pt.vy+=0.15; pt.life--; }
  particles=particles.filter(p=>p.life>0);
  for(const t of floatTexts){ t.y-=0.7; t.life--; }
  floatTexts=floatTexts.filter(t=>t.life>0);
  if(shake>0) shake--;
  camX = constrain(player.x-W*0.38, 0, WORLD_W-W);
  if(player.hp<=0) state="over";
}

function fire(){
  const up = keyIsDown(UP_ARROW)||keyIsDown(87);
  const down = keyIsDown(DOWN_ARROW)||keyIsDown(83);
  let ang = player.face>0?0:PI;
  if(up) ang = player.face>0?-PI/4:-3*PI/4;
  if(down && player.vy!==0) ang = player.face>0?PI/4:3*PI/4;
  if(up && !keyIsDown(LEFT_ARROW) && !keyIsDown(RIGHT_ARROW) && !keyIsDown(65) && !keyIsDown(68)) ang=-HALF_PI;
  const sx=player.x+15+cos(ang)*22, sy=player.y+18+sin(ang)*22;
  const adrenaline = hrSim>118;
  const mk=(a,sp,dmg,r,pierce,col)=>bullets.push({x:sx,y:sy,vx:cos(a)*sp,vy:sin(a)*sp,life:70,dmg,r,pierce,plane:player.plane,col});
  const w=player.weapon, f=player.fusion;
  if(f){ // fusion weapons
    if(f==="SL"){ for(let i=-2;i<=2;i++) mk(ang+i*0.16,11,1,4,true,color(120,230,255)); player.fireCd=13; }
    else if(f==="SF"){ for(let i=-2;i<=2;i++) mk(ang+i*0.22,8,1,6,false,color(255,150,60)); player.fireCd=11; }
    else if(f==="LF"){ mk(ang,12,2,7,true,color(255,110,200)); player.fireCd=12; }
    else { mk(ang,10,2,5,false,color(255,255,160)); player.fireCd=9; }
  } else if(w==="S"){ const n=adrenaline?5:3; for(let i=0;i<n;i++) mk(ang+(i-(n-1)/2)*0.18,9,1,4,false,color(255,230,120)); player.fireCd=10; }
  else if(w==="L"){ mk(ang,13,1,4,true,color(120,230,255)); player.fireCd=7; }
  else if(w==="F"){ mk(ang+random(-0.06,0.06),8,1,6,false,color(255,150,60)); player.fireCd=5; }
  else { mk(ang,10,1,4,false,color(255,255,200)); player.fireCd=8; }
}
function gainWeapon(kind){
  if(player.weapon!=="N" && player.weapon!==kind && !player.fusion){
    const order={S:0,L:1,F:2};
    player.fusion=[player.weapon,kind].sort((a,b)=>order[a]-order[b]).join("");
    const names={SL:"扇形雷射",SF:"散射火焰",LF:"電漿穿透炮"};
    addText(player.x,player.y-40,"武器融合："+(names[player.fusion]||player.fusion)+"！",color(140,255,200));
  } else {
    player.weapon=kind; player.fusion="";
    addText(player.x,player.y-40,"取得武器 "+kind,color(255,240,150));
  }
  score+=50;
}
function hitPlayer(){
  player.hp--; player.invuln=80; shake=8;
  player.weapon="N"; player.fusion=""; // Contra rule: lose weapon on hit
  burst(player.x+15,player.y+20,color(255,80,80),14);
  addText(player.x,player.y-30,"受擊！武器遺失",color(255,120,120));
}
function tryParry(){
  if(player.bt<25) { addText(player.x,player.y-36,"子彈時間能量不足",color(200)); return; }
  let best=null,bd=1e9;
  for(const b of eBullets){ if(b.parryable){ const d=dist(b.x,b.y,player.x+15,player.y+20); if(d<bd){bd=d;best=b;} } }
  if(best && bd<120){
    best.life=0; player.bt-=25; player.btSlow = hrSim<80?110:70; shake=4;
    // deflect as a big shot toward nearest enemy/boss
    let tx=player.x+player.face*300, ty=player.y;
    let tgt=null,td=1e9;
    for(const e of enemies){ const d=dist(e.x,e.y,player.x,player.y); if(d<td){td=d;tgt=e;} }
    if(boss&&boss.hp>0){ const d=dist(boss.x,boss.y,player.x,player.y); if(d<td){tgt=boss;} }
    if(tgt){ tx=tgt.x; ty=tgt.y; }
    const a=atan2(ty-(player.y+20),tx-(player.x+15));
    bullets.push({x:player.x+15,y:player.y+20,vx:cos(a)*13,vy:sin(a)*13,life:80,dmg:6,r:9,pierce:true,plane:player.plane,col:color(120,255,160)});
    addText(player.x,player.y-40,"反制成功！",color(120,255,160));
    score+=100;
  }
}
function spawnEnemy(s){
  const g=groundFor(s.plane);
  if(s.type==="runner") enemies.push({type:s.type,plane:s.plane,x:s.x,y:g-20,r:18,hp:2,score:100,fireT:random(60,120)});
  if(s.type==="turret") enemies.push({type:s.type,plane:s.plane,x:s.x,y:g-22,r:20,hp:4,score:200,fireT:80});
  if(s.type==="sniper") enemies.push({type:s.type,plane:s.plane,x:s.x,y:g-24,r:17,hp:2,score:250,fireT:50});
  if(s.type==="drone") enemies.push({type:s.type,plane:s.plane,x:s.x,y:g-110,r:16,hp:2,score:150,fireT:90,ph:random(6)});
}
function updateEnemy(e,slow,adrenaline){
  const dx=player.x-e.x;
  if(e.type==="runner" && Math.abs(dx)<520) e.x += Math.sign(dx)*(adrenaline?2.0:1.5)*slow;
  if(e.type==="drone"){ e.x+=Math.sign(dx)*0.9*slow; e.y+=sin(frame*0.08+e.ph)*1.2; }
  e.fireT-=slow;
  if(e.fireT<=0 && Math.abs(dx)<560){
    e.fireT = e.type==="sniper"?110:random(90,150);
    const a=atan2((player.y+20)-e.y,(player.x+15)-e.x);
    const parryable = random()<0.35; // green bullets can be parried (avoid naming it "green": p5 has a green() function)
    eBullets.push({x:e.x,y:e.y,vx:cos(a)*(e.type==="sniper"?5.2:3.6),vy:sin(a)*(e.type==="sniper"?5.2:3.6),life:220,plane:e.plane,parryable});
  }
}
function spawnBoss(){
  boss={x:5050,y:FG_GROUND-90,plane:0,hp:70,maxHp:70,fireT:60,planeT:240,ph:0};
}
function updateBoss(slow){
  boss.ph+=0.03*slow; boss.y = groundFor(boss.plane)-90+sin(boss.ph)*14;
  boss.planeT-=slow;
  if(boss.planeT<=0){ boss.plane=1-boss.plane; boss.planeT=260; addText(boss.x,boss.y-90,boss.plane===0?"BOSS 切到前景！":"BOSS 切到背景！",color(255,200,120)); }
  boss.fireT-=slow;
  if(boss.fireT<=0){
    boss.fireT=75;
    for(let i=-1;i<=1;i++){
      const a=atan2((player.y+20)-boss.y,(player.x+15)-boss.x)+i*0.22;
      eBullets.push({x:boss.x-40,y:boss.y,vx:cos(a)*3.8,vy:sin(a)*3.8,life:240,plane:boss.plane,parryable:i===0});
    }
  }
}
function burst(x,y,col,n){ for(let i=0;i<n;i++) particles.push({x,y,vx:random(-3,3),vy:random(-4,1),life:random(14,30),col}); }
function addText(x,y,msg,col){ floatTexts.push({x,y,msg,col,life:90}); }

function mousePressed(){
  // Clicking the preview both focuses the keyboard and starts the game.
  if(state==="title"){ state="play"; return false; }
  if(state==="win"||state==="over"){ resetGame(); state="play"; return false; }
}
function touchStarted(){
  if(state==="title"){ state="play"; return false; }
  if(state==="win"||state==="over"){ resetGame(); state="play"; return false; }
}
function keyPressed(){
  if(state==="title" && (keyCode===13||key==="Enter"||key===" ")){ state="play"; return false; }
  if((state==="win"||state==="over") && (key==="r"||key==="R")){ resetGame(); state="play"; return false; }
  if(state!=="play") return;
  if(key==="z"||key==="Z"||key==="k"||key==="K"){
    if(player.jumps<2){ player.vy=-11.5; player.jumps++; }
  }
  if(key==="c"||key==="C"){
    player.plane=1-player.plane;
    player.y=groundFor(player.plane)-player.h*scaleFor(player.plane);
    player.vy=0; player.jumps=0;
    burst(player.x+15,player.y+20,color(160,220,255),10);
    addText(player.x,player.y-34,player.plane===0?"前景":"背景屋頂",color(170,225,255));
  }
  if(key===" ") tryParry();
  if(key==="r"||key==="R"){ resetGame(); state="play"; }
  if(keyCode===32||keyCode===37||keyCode===38||keyCode===39||keyCode===40) return false; // stop page scrolling
}

// ---------------- drawing ----------------
function drawWorld(){
  push();
  if(shake>0) translate(random(-shake,shake),random(-shake,shake));
  // sky + parallax
  for(let i=0;i<6;i++){ fill(255,255,255,180); noStroke(); ellipse(((i*260-frame*0.1)%1100)-60,60+i*8,90,26); }
  fill(90,160,90); // far hills
  for(let x=-((camX*0.3)%240);x<W;x+=240) triangle(x,BG_GROUND+40,x+120,BG_GROUND-120,x+240,BG_GROUND+40);
  // background lane (rooftops)
  fill(120,130,150); rect(0,BG_GROUND,W,26);
  fill(100,110,130);
  for(let x=-((camX*0.7)%180);x<W;x+=180) rect(x,BG_GROUND-34,110,34);
  // foreground ground
  fill(70,150,80); rect(0,FG_GROUND,W,H-FG_GROUND);
  fill(55,120,65); for(let x=-((camX)%60);x<W;x+=60) rect(x,FG_GROUND,30,8);
  // goal flag
  const gx=5250-camX; if(gx>-50&&gx<W+50){ stroke(80); line(gx,FG_GROUND,gx,FG_GROUND-90); noStroke(); fill(255,90,90); triangle(gx,FG_GROUND-90,gx+34,FG_GROUND-78,gx,FG_GROUND-66); }

  const toX=x=>x-camX;
  // pickups
  for(const p of pickups){ if(p.taken) continue; const x=toX(p.x), y=p.y+sin(frame*0.08+p.bob)*5;
    fill(255,220,80); stroke(180,140,20); rect(x-13,y-13,26,26,5); noStroke(); fill(60); textAlign(CENTER,CENTER); textSize(16); text(p.kind,x,y+1); }
  // enemies: background first
  for(const e of enemies.filter(e=>e.plane===1)) drawEnemy(e,toX(e.x));
  if(boss&&boss.plane===1) drawBoss(toX(boss.x));
  if(player.plane===1) drawPlayer(toX(player.x));
  for(const e of enemies.filter(e=>e.plane===0)) drawEnemy(e,toX(e.x));
  if(boss&&boss.plane===0) drawBoss(toX(boss.x));
  if(player.plane===0) drawPlayer(toX(player.x));
  // bullets
  for(const b of bullets){ fill(b.col); noStroke(); circle(toX(b.x),b.y,b.r*2); }
  for(const b of eBullets){ fill(b.parryable?color(80,255,120):color(255,70,70)); noStroke(); circle(toX(b.x),b.y,b.parryable?13:10);
    if(b.parryable){ noFill(); stroke(80,255,120); circle(toX(b.x),b.y,20+sin(frame*0.3)*3); noStroke(); } }
  // focus laser sight
  if(hrSim<80 && state==="play"){ stroke(255,80,80,140); const a=player.face>0?0:PI; line(toX(player.x)+15,player.y+18,toX(player.x)+15+cos(a)*150,player.y+18+sin(a)*150); noStroke(); }
  for(const pt of particles){ fill(pt.col); circle(toX(pt.x),pt.y,5); }
  textAlign(CENTER); textSize(15);
  for(const t of floatTexts){ fill(t.col); text(t.msg,toX(t.x),t.y); }
  if(player.btSlow>0){ fill(120,200,255,28); rect(0,0,W,H); }
  pop();
}
function drawPlayer(x){
  const s=scaleFor(player.plane);
  push(); translate(x+15,player.y+player.h*s); scale(player.face*s,s);
  if(player.invuln>0 && frame%6<3) tint(255,120);
  noStroke();
  fill(40,90,200); rect(-9,-26,18,20,4);          // body
  fill(255,205,160); circle(0,-34,18);            // head
  fill(255,80,80); rect(-9,-44,18,6,3);           // headband
  fill(30,30,30); rect(6,-24,22,6,3);             // gun
  fill(50,60,90); rect(-9,-8,7,8); rect(3,-8,7,8);// legs
  pop();
  // plane ring
  noFill(); stroke(player.plane===0?color(255,220,80):color(140,220,255)); ellipse(x+15,player.y+player.h*s+3,36,9); noStroke();
}
function drawEnemy(e,x){
  const s=scaleFor(e.plane); push(); translate(x,e.y); scale(s);
  noStroke();
  if(e.type==="runner"){ fill(200,60,60); rect(-11,-16,22,26,5); fill(255,205,160); circle(0,-24,15); }
  else if(e.type==="turret"){ fill(90,90,110); rect(-16,-10,32,20,4); fill(60,60,80); circle(0,-16,20); rect(-22,-18,18,5); }
  else if(e.type==="sniper"){ fill(120,60,180); rect(-10,-18,20,26,5); fill(255,205,160); circle(0,-26,14); stroke(255,60,60); line(-6,-20,-40,-20); noStroke(); }
  else { fill(240,160,40); ellipse(0,0,34,16); fill(80); circle(-6,0,8); }
  pop();
  if(e.plane===1){ fill(255,255,255,200); textAlign(CENTER); textSize(10); text("背景",x,e.y-36); }
}
function drawBoss(x){
  if(!boss||boss.hp<=0) return;
  push(); translate(x,boss.y); noStroke();
  fill(70,75,95); rect(-55,-55,110,95,10);
  fill(255,90,90); circle(0,-10,44);            // core
  fill(255,220,120); circle(0,-10,20);
  fill(90,95,120); rect(-80,-30,26,60,6); rect(54,-30,26,60,6);
  pop();
  // hp bar
  fill(0,0,0,120); rect(x-70,boss.y-85,140,10);
  fill(255,80,80); rect(x-70,boss.y-85,140*boss.hp/boss.maxHp,10);
  fill(255); textAlign(CENTER); textSize(12);
  text(boss.plane===player.plane?"核心可攻擊！":"切換平面（C）攻擊核心",x,boss.y-92);
}
function drawHUD(){
  fill(0,0,0,110); noStroke(); rect(0,0,W,54);
  fill(255); textAlign(LEFT,CENTER); textSize(15);
  let hearts=""; for(let i=0;i<player.maxHp;i++) hearts+= i<player.hp?"❤":"♡";
  text(hearts+"  分數 "+score,12,16);
  const wname = player.fusion? ("融合:"+player.fusion) : ("武器:"+player.weapon);
  text(wname+"   平面:"+(player.plane===0?"前景":"背景")+"（C切換）",12,38);
  // bullet-time meter
  text("子彈時間",330,16); fill(60); rect(410,8,150,12); fill(120,220,255); rect(410,8,150*player.bt/100,12);
  fill(255); text("綠彈靠近按 Space 反制",330,38);
  // HR gauge
  const hrCol = hrSim>118?color(255,90,90):(hrSim<80?color(120,255,170):color(255,220,120));
  fill(hrCol); text("模擬心率 "+round(hrSim)+" bpm "+(hrSim>118?"腎上腺素！":(hrSim<80?"專注模式":"")),610,16);
  fill(60); rect(610,28,150,10); fill(hrCol); rect(610,28,150*(hrSim-55)/110,10);
  fill(255); text("進度",790,16); fill(60); rect(790,28,150,10); fill(120,255,150); rect(790,28,150*player.x/WORLD_W,10);
  textAlign(CENTER); textSize(12); fill(255,255,255,200);
  text("←→移動 ↑↓瞄準 Z跳躍 X射擊 C切平面 Space反制 [ ]心率 R重開",W/2,H-12);
}
function drawTitle(){
  fill(30,60,110); rect(0,0,W,H);
  fill(255); textAlign(CENTER);
  textSize(40); text("雙平面魂斗羅",W/2,120);
  textSize(17); text("Dual-Plane Run & Gun — 創新玩法原型",W/2,152);
  textSize(15); fill(220,240,255);
  text("1) 按 C 在「前景地面 / 背景屋頂」之間切換，只有同平面能打中敵人",W/2,205);
  text("2) 綠色子彈靠近時按 Space 反制：子彈時間 + 把子彈打回去",W/2,232);
  text("3) 連續撿兩種武器會融合（S散射 / L雷射 / F火焰），受擊會遺失",W/2,259);
  text("4) 模擬心率影響玩法：高心率=腎上腺素加速，低心率=專注雷射瞄準（[ ] 調整）",W/2,286);
  fill(255,240,160); textSize(18); text("點一下畫面 或 按 Enter 開始",W/2,350);
  textSize(13); fill(200); text("操作：←→移動 ↑↓瞄準 Z跳躍(可二段) X射擊 C切平面 Space反制",W/2,385);
}
function drawEnd(){
  fill(0,0,0,150); rect(0,0,W,H); fill(255); textAlign(CENTER);
  textSize(38); text(state==="win"?"任務完成！🎉":"任務失敗",W/2,220);
  textSize(18); text("分數 "+score+"　模擬心率峰值玩法已體驗",W/2,262);
  textSize(15); text("按 R 重新開始",W/2,300);
}
