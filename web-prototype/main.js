const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
function resizeCanvas(){
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  // avoid zero size
  const w = Math.max(1, rect.width || canvas.clientWidth || 800);
  const h = Math.max(1, rect.height || canvas.clientHeight || 600);
  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
resizeCanvas();
window.addEventListener('resize', ()=>{ resizeCanvas() });

// Utilities
const dist = (ax,ay,bx,by)=>Math.hypot(ax-bx,ay-by);
function segPointDist(x1,y1,x2,y2,px,py){
  const lx = x2-x1, ly=y2-y1;
  const l2 = lx*lx+ly*ly; if(l2===0) return dist(px,py,x1,y1);
  let t = ((px-x1)*lx + (py-y1)*ly)/l2; t = Math.max(0,Math.min(1,t));
  const projx = x1 + t*lx, projy = y1 + t*ly; return dist(px,py,projx,projy);
}

// Game state
const player = {x:200,y:480,w:36,h:48,vx:0,vy:0,speed:220,jump:520,ground:false,color:'#FFD54A',hp:10,maxHp:10,onRope:false}; // 치즈 노란색
const gravity = 1400;
const platforms = [
  {x:0,y:600,w:1200,h:120},
  {x:300,y:480,w:180,h:18},
  {x:580,y:380,w:200,h:18},
  {x:900,y:500,w:160,h:18}
];
// ropes will be placed on certain platforms (top center)
let ropes = [];
function generateRopes(){
  ropes = [];
  for(const p of platforms){
    // skip ground platform (very wide and at bottom)
    if(p.w>500) continue;
    // place rope at center of platform
    const rx = p.x + p.w/2;
    const ry = p.y; // top of platform
    ropes.push({x:rx,y:ry,h:160});
  }
}
generateRopes();

// Enemies (좀비 고양이) with patrol pattern
const enemies = [];
function spawnEnemy(x,y,range=80){
  enemies.push({
    x,y,r:20,progress:0,rescued:false,
    patrolX:[x-range,x+range], dir:Math.random()<0.5?-1:1,
    speed:50, state:'moving', stateTimer:0, pauseDuration:0.6,
    vy:0, ground:false
  });
}
spawnEnemy(380,440,60); spawnEnemy(640,340,80); spawnEnemy(920,460,70);

// Drawing
let mouse = {x:0,y:0,down:false};
const brushRadius = 26;
const mouseLimitRadius = 180; // 플레이어 중심으로 드로잉 가능 반경
let path = [];

// Paint gauge
const paint = {max:100,cur:100,consumption:45,regen:22,enabled:true};

// pickups (health)
const pickups = [];
function placePickup(x,y){ pickups.push({x,y,r:12,type:'hp'}) }
placePickup(350,560); placePickup(620,340); placePickup(980,460);

// Input
const keys = {};
window.addEventListener('keydown', e=>{keys[e.key.toLowerCase()]=true; if(e.key==='Escape'){paused = !paused}});
window.addEventListener('keyup', e=>{keys[e.key.toLowerCase()]=false});
canvas.addEventListener('mousedown', e=>{mouse.down=true; path = [{x:mouse.x,y:mouse.y,time:Date.now()}]});
window.addEventListener('mouseup', e=>{mouse.down=false; path = []});
canvas.addEventListener('mousemove', e=>{const rect = canvas.getBoundingClientRect(); mouse.x = e.clientX - rect.left; mouse.y = e.clientY - rect.top; if(mouse.down){path.push({x:mouse.x,y:mouse.y,time:Date.now()}); if(path.length>80) path.shift()}});

let last = performance.now(); let paused = false;
const uiRescued = document.getElementById('rescued');
const bossUI = document.getElementById('bossUI');
const bossBar = document.getElementById('bossBar');
const overlay = document.getElementById('overlay');

function update(dt){
  // Player movement
  player.vx = 0;
  if(player.onRope){
    // climb or drop while on rope
    const climbSpeed = 120; // tuned
    if(keys['w']||keys['arrowup']) player.y -= climbSpeed*dt;
    if(keys['s']||keys['arrowdown']) player.y += climbSpeed*dt;
    // require horizontal input to drop (avoid accidental fall)
    if(keys['a']||keys['d']||keys['arrowleft']||keys['arrowright']) player.onRope = false;
    player.vy = 0;
    player.vx = 0;
  } else {
    if(keys['a']||keys['arrowleft']) player.vx = -player.speed;
    if(keys['d']||keys['arrowright']) player.vx = player.speed;
    if((keys['w']||keys['arrowup']) && player.ground){ player.vy = -player.jump; player.ground=false }
  }
  // physics
  if(!player.onRope) player.vy += gravity*dt; else player.vy = 0;
  player.x += player.vx*dt; player.y += player.vy*dt;
  // platform collision
  player.ground = false;
  for(const p of platforms){
    if(player.x + player.w > p.x && player.x < p.x + p.w){
      if(player.y + player.h > p.y && player.y + player.h - player.vy*dt <= p.y){
        player.y = p.y - player.h; player.vy = 0; player.ground = true;
      }
    }
  }
  // clamp
  player.x = Math.max(0, Math.min(canvas.width - player.w, player.x));
  player.y = Math.min(canvas.height - player.h, player.y);

  // rope detection: only enter rope if pressing W and near rope top (not automatic)
  if(!player.onRope && (keys['w']||keys['arrowup'])){
    const px = player.x + player.w/2; const py = player.y + player.h; // feet
    for(const r of ropes){
      // tighter condition: must be directly under rope top (on platform) or slightly below
      const topY = r.y - r.h;
      if(Math.abs(px - r.x) < 28 && py >= topY - 8 && py <= r.y + 12){ player.onRope = true; player.vy = 0; break }
    }
  }

  // pickups collision
  for(let i=pickups.length-1;i>=0;i--){ const p=pickups[i]; if(dist(player.x+player.w/2,player.y+player.h/2,p.x,p.y)<= p.r+Math.max(player.w,player.h)/2){ if(p.type==='hp'){ player.hp = Math.min(player.maxHp, player.hp+3) } pickups.splice(i,1) } }

  // enemy physics and platform collision
  for(const e of enemies){
    if(e.rescued) continue;
    // gravity
    e.vy += gravity * dt;
    e.y += e.vy * dt;
    e.ground = false;
    for(const p of platforms){
      if(e.x + e.r > p.x && e.x - e.r < p.x + p.w){
        if(e.y + e.r > p.y && e.y + e.r - e.vy*dt <= p.y){
          e.y = p.y - e.r; e.vy = 0; e.ground = true;
        }
      }
    }
    if(e.y > canvas.height - e.r){ e.y = canvas.height - e.r; e.vy = 0; e.ground = true }
  }

  // Drawing logic: only if mouse down, within radius from player center, and paint available
  const px = player.x + player.w/2, py = player.y + player.h/2;
  const mouseDist = dist(px,py,mouse.x,mouse.y);
  const canDraw = mouse.down && mouseDist <= mouseLimitRadius && paint.cur>0 && !paused;
  if(canDraw){
    // consume paint per second
    paint.cur = Math.max(0, paint.cur - paint.consumption * dt);
    // check path segments vs enemies
    for(let i=1;i<path.length;i++){
      const a = path[i-1], b = path[i];
      for(const e of enemies){ if(e.rescued) continue; const d = segPointDist(a.x,a.y,b.x,b.y,e.x,e.y); if(d <= brushRadius){ e.progress += 1.6 * dt; if(e.progress>=1){ e.progress=1; e.rescued=true } } }
    }
  } else {
    // regen
    paint.cur = Math.min(paint.max, paint.cur + paint.regen * dt);
  }

  // enemy patrol behavior (state machine)
  for(const e of enemies){
    if(e.rescued) continue;
    if(e.state === 'moving'){
      e.x += e.dir * e.speed * dt;
      if(e.x <= e.patrolX[0]){ e.x = e.patrolX[0]; e.state = 'pause'; e.stateTimer = e.pauseDuration; e.dir = 1 }
      else if(e.x >= e.patrolX[1]){ e.x = e.patrolX[1]; e.state = 'pause'; e.stateTimer = e.pauseDuration; e.dir = -1 }
    } else if(e.state === 'pause'){
      e.stateTimer -= dt; if(e.stateTimer <= 0) e.state = 'moving';
    }
  }

  // cave opening when all rescued
  const rescuedCount = enemies.filter(e=>e.rescued).length;
  if(rescuedCount === enemies.length && cave.closed){ cave.closed = false }

  // entering cave triggers boss (once)
  if(!cave.entered && !cave.closed){ const cx = cave.x, cy = cave.y; if(player.x + player.w > cx && player.x < cx + cave.w && player.y + player.h > cy && player.y < cy + cave.h){ cave.entered = true; startBoss(); } }

  // boss updates
  if(bossFight){ updateBoss(dt); updateSpikes(dt); updateBombs(dt); }
}

function draw(){
  ctx.clearRect(0,0,canvas.width,canvas.height);
  // background
  ctx.fillStyle = '#f0f0f3'; ctx.fillRect(0,0,canvas.width,canvas.height);
  // platforms
  for(const p of platforms){ ctx.fillStyle='#6b4f3b'; ctx.fillRect(p.x,p.y,p.w,p.h) }
  // ropes
  for(const r of ropes){ ctx.beginPath(); ctx.strokeStyle='#8b5a2b'; ctx.lineWidth=4; ctx.moveTo(r.x,r.y); ctx.lineTo(r.x,r.y-r.h); ctx.stroke(); ctx.beginPath(); ctx.fillStyle='#7a5a3a'; ctx.arc(r.x,r.y-r.h,8,0,Math.PI*2); ctx.fill(); }
  // enemies
  for(const e of enemies){
    // draw body: grayscale -> colored when progress
    const t = e.progress; // 0..1
    const gray = Math.round(60 + (1-t)*160);
    const colorR = Math.round(200*t + (1-t)*gray);
    const colorG = Math.round(120*t + (1-t)*gray);
    const colorB = Math.round(50*t + (1-t)*gray);
    ctx.beginPath(); ctx.fillStyle = `rgb(${colorR},${colorG},${colorB})`; ctx.arc(e.x,e.y,e.r,0,Math.PI*2); ctx.fill();
    // outline when zombie
    if(!e.rescued){ ctx.strokeStyle='rgba(0,0,0,0.25)'; ctx.lineWidth=2; ctx.stroke() }
  }
  // player (simple cat shape)
  const px = player.x + player.w/2, py = player.y + player.h/2;
  // body
  ctx.fillStyle = player.color; ctx.beginPath(); ctx.ellipse(px, py+6, player.w*0.6, player.h*0.6, 0, 0, Math.PI*2); ctx.fill();
  // head
  ctx.beginPath(); ctx.arc(px, player.y+12, 14, 0, Math.PI*2); ctx.fill();
  // ears
  ctx.beginPath(); ctx.moveTo(px-10, player.y+4); ctx.lineTo(px-18, player.y-6); ctx.lineTo(px-2, player.y+2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(px+10, player.y+4); ctx.lineTo(px+18, player.y-6); ctx.lineTo(px+2, player.y+2); ctx.fill();
  // face (eyes simple)
  ctx.fillStyle='#222'; ctx.beginPath(); ctx.arc(px-5, player.y+12, 2.6,0,Math.PI*2); ctx.arc(px+5, player.y+12, 2.6,0,Math.PI*2); ctx.fill();
  // draw HP
  ctx.fillStyle='rgba(255,255,255,0.95)'; ctx.font='14px Noto Sans,Arial'; ctx.textAlign='left'; ctx.fillText(`HP: ${player.hp} / ${player.maxHp}`, 18, 120);
  // draw drawing path
  if(path.length>1){ ctx.lineWidth = brushRadius*2; ctx.lineCap='round'; ctx.lineJoin='round'; ctx.strokeStyle='rgba(255,200,120,0.9)'; ctx.beginPath(); ctx.moveTo(path[0].x,path[0].y); for(let i=1;i<path.length;i++) ctx.lineTo(path[i].x,path[i].y); ctx.stroke(); }
  // draw player-radius guide
  ctx.beginPath(); ctx.strokeStyle='rgba(0,0,0,0.12)'; ctx.lineWidth=2; ctx.arc(px,py,mouseLimitRadius,0,Math.PI*2); ctx.stroke();
  // paint gauge around player
  const pct = paint.cur/paint.max;
  const start = -Math.PI/2, end = start + Math.PI*2*pct;
  // bg circle
  ctx.beginPath(); ctx.fillStyle='rgba(255,255,255,0.9)'; ctx.arc(px,py - player.h - 26,40,0,Math.PI*2); ctx.fill();
  // gauge arc
  ctx.beginPath(); ctx.strokeStyle='#37b'; ctx.lineWidth=8; ctx.arc(px,py - player.h - 26,34,start,end); ctx.stroke();
  // gauge text
  ctx.fillStyle='#222'; ctx.font='12px Noto Sans,Arial'; ctx.textAlign='center'; ctx.fillText(`물감 ${Math.round(pct*100)}%`, px, py - player.h - 26 + 4);
  // mouse pos
  ctx.beginPath(); ctx.fillStyle='rgba(255,255,255,0.6)'; ctx.arc(mouse.x,mouse.y,6,0,Math.PI*2); ctx.fill();

  // pickups
  for(const p of pickups){ ctx.beginPath(); ctx.fillStyle='#ffcc66'; ctx.arc(p.x,p.y,p.r,0,Math.PI*2); ctx.fill(); ctx.fillStyle='#aa5'; ctx.fillText('+', p.x-4, p.y+4) }

  // cave
  ctx.fillStyle = cave.closed? '#333' : '#6a3'; ctx.fillRect(cave.x,cave.y,cave.w,cave.h);
  if(cave.closed){ ctx.fillStyle='rgba(0,0,0,0.6)'; ctx.fillText('동굴 (닫힘)', cave.x+8, cave.y+24) } else { ctx.fillStyle='rgba(255,255,255,0.9)'; ctx.fillText('동굴 (입장 가능)', cave.x+8, cave.y+24) }

  // boss paints
  for(const bp of bossPaints){ ctx.beginPath(); ctx.fillStyle='#66ccff'; ctx.arc(bp.x,bp.y,bp.r,0,Math.PI*2); ctx.fill() }

  // projectiles
  for(const pr of projectiles){ ctx.beginPath(); ctx.fillStyle='rgba(255,80,80,0.95)'; ctx.arc(pr.x,pr.y,10,0,Math.PI*2); ctx.fill(); }

  // spikes
  for(const s of spikes){ if(!s.active){ ctx.fillStyle='rgba(255,80,80,0.35)'; ctx.fillRect(s.x-30,s.y-8,60,8); } else { ctx.fillStyle='rgba(200,20,20,0.95)'; ctx.beginPath(); ctx.moveTo(s.x-36,s.y); ctx.lineTo(s.x,s.y-28); ctx.lineTo(s.x+36,s.y); ctx.fill() } }

  // bombs (hover and indicator)
  for(const b of bombs){ if(!b.launched){ ctx.beginPath(); ctx.fillStyle='rgba(255,60,60,0.9)'; ctx.arc(b.x,b.y,12,0,Math.PI*2); ctx.fill(); ctx.fillStyle='rgba(255,0,0,0.45)'; ctx.fillRect(b.targetX-18, b.targetY-6, 36, 12); } else { ctx.beginPath(); ctx.fillStyle='rgba(180,30,120,0.95)'; ctx.arc(b.x,b.y,12,0,Math.PI*2); ctx.fill(); } }

  // boss draw
  if(boss){ ctx.beginPath(); ctx.fillStyle='#111'; ctx.arc(boss.x,boss.y,44,0,Math.PI*2); ctx.fill(); ctx.fillStyle='#000'; ctx.fillText('네로', boss.x-12, boss.y-50); }
}

// Cave door and boss trigger
const cave = {x:1040,y:520,w:120,h:200,closed:true,entered:false};

// Boss
let boss = null; let bossFight = false; let projectiles = []; let bossPaints = [];
function startBoss(){ bossFight = true; boss = {x:cave.x+40,y:cave.y+20,vx:0,vy:0,speed:80,maxHp:30,hp:30,attacking:false,lastProjT:0,lastAttackT:0,phase:1}; bossUI.classList.remove('hidden'); overlay.classList.add('hidden'); }

function spawnBossProjectile(){
  projectiles.push({x:boss.x,y:boss.y,life:3});
}

function spawnBossPaint(){ if(bossPaints.length>=5) return; const px = 80 + Math.random()*(canvas.width-160); const py = 140 + Math.random()*(canvas.height-260); bossPaints.push({x:px,y:py,r:10}); }

function updateBoss(dt){
  if(!boss) return;
  // movement: follow player unless attacking
  if(!boss.attacking){ const dir = Math.sign((player.x+player.w/2) - boss.x); boss.x += dir * boss.speed * dt; }
  // phase switch
  if(boss.hp <= boss.maxHp/2) boss.phase = 2;

  // projectiles (homing)
  for(let i=projectiles.length-1;i>=0;i--){ const pr = projectiles[i]; pr.life -= dt; if(pr.life<=0) {projectiles.splice(i,1); continue;} // home slightly
    const angle = Math.atan2((player.y+player.h/2)-pr.y, (player.x+player.w/2)-pr.x); pr.x += Math.cos(angle)*160*dt; pr.y += Math.sin(angle)*160*dt; // collision
    if(dist(pr.x,pr.y,player.x+player.w/2,player.y+player.h/2) < 18){ player.hp = Math.max(0, player.hp-1); projectiles.splice(i,1); }
  }

  // boss paint spawner
  boss.lastProjT = (boss.lastProjT||0) + dt; if(boss.lastProjT>=1){ spawnBossPaint(); boss.lastProjT=0 }

  // phase attacks
  boss.lastAttackT += dt;
  if(boss.phase===1){
    if(boss.lastAttackT >= 10){ boss.attacking = true; spawnBossProjectile(); boss.lastAttackT = 0; setTimeout(()=>boss.attacking=false,3000); }
  } else {
    if(boss.lastAttackT >= 4){ boss.attacking = true; // pick random: spike or bomb
      const pick = Math.random()<0.5? 'spike' : 'bomb';
      if(pick==='spike'){
        // predictive floor: follow x for 0.8s then lock and spawn spike after delay
        const predictX = player.x + player.w/2;
        // simple implementation: create a spike event
        spikes.push({x:predictX,y:canvas.height-120,life:1.2,timer:0,active:false});
        setTimeout(()=>boss.attacking=false,1200);
      } else {
        // paint bomb: hover above boss then throw
        const bomb = {x:boss.x,y:boss.y-30,hover:0.9,targetX:player.x+player.w/2,targetY:player.y+player.h/2,launched:false,timer:0};
        bombs.push(bomb);
        setTimeout(()=>boss.attacking=false,1200);
      }
      boss.lastAttackT = 0;
    }
  }
}

// spikes and bombs
const spikes = []; const bombs = [];

function updateSpikes(dt){ for(let i=spikes.length-1;i>=0;i--){ const s=spikes[i]; s.timer+=dt; if(s.timer>=0.8 && !s.active){ s.active=true } if(s.timer>=1.2){ spikes.splice(i,1); continue } if(s.active && Math.abs((player.x+player.w/2)-s.x) < 36 && player.y+player.h > s.y-6){ player.hp = Math.max(0, player.hp-2) } } }
function updateBombs(dt){ for(let i=bombs.length-1;i>=0;i--){ const b=bombs[i]; if(!b.launched){ b.hover -= dt; if(b.hover<=0){ b.launched=true; b.vx = (b.targetX-b.x)/0.8; b.vy = (b.targetY-b.y)/0.8 } } else { b.x += b.vx*dt; b.y += b.vy*dt; b.timer += dt; if(b.timer>=0.8){ // explode area
        // damage if player close
        if(dist(b.x,b.y,player.x+player.w/2,player.y+player.h/2) < 60){ player.hp = Math.max(0, player.hp-3) }
        bombs.splice(i,1); continue;
      } } } }


function gameLoop(now){
  const dt = Math.min(0.032, (now - last)/1000); last = now;
  if(!paused){ update(dt); }
  draw();
  // update UI
  const rescuedCount = enemies.filter(e=>e.rescued).length; uiRescued.textContent = `구출: ${rescuedCount} / ${enemies.length}`;
  // boss UI
  if(boss){ bossBar.style.width = `${(boss.hp/boss.maxHp)*100}%`; bossUI.classList.remove('hidden'); } else { bossUI.classList.add('hidden') }

  // boss fight paint pickups -> player paint collect
  for(let i=bossPaints.length-1;i>=0;i--){ const bp=bossPaints[i]; if(dist(bp.x,bp.y,player.x+player.w/2,player.y+player.h/2) < 22){ paint.cur = Math.min(paint.max, paint.cur + 18); bossPaints.splice(i,1) } }

  // boss death
  if(boss && boss.hp<=0){ boss = null; bossFight=false; overlay.classList.remove('hidden'); overlay.textContent = '네로 기절! 승리!'; }
  // player death
  if(player.hp<=0){ overlay.classList.remove('hidden'); overlay.textContent = '게임오버'; paused = true }
  requestAnimationFrame(gameLoop);
}
requestAnimationFrame(gameLoop);

// Simple touch: click to teleport mouse pos for testing
canvas.addEventListener('click', (e)=>{});

// Expose for debugging
window._game = {player,enemies,platforms};
