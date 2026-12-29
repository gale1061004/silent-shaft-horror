import * as THREE from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
const R=THREE.MathUtils,$=id=>document.getElementById(id);
const scene=new THREE.Scene();scene.background=new THREE.Color(0x020203);scene.fog=new THREE.FogExp2(0x020203,0.16);
const cam=new THREE.PerspectiveCamera(75,innerWidth/innerHeight,0.05,80);scene.add(cam);
const ren=new THREE.WebGLRenderer({antialias:true});ren.setSize(innerWidth,innerHeight);ren.setPixelRatio(Math.min(devicePixelRatio,2));
ren.shadowMap.enabled=true;ren.shadowMap.type=THREE.PCFSoftShadowMap;ren.toneMapping=THREE.ACESFilmicToneMapping;ren.toneMappingExposure=1.1;document.body.prepend(ren.domElement);
const comp=new EffectComposer(ren);comp.addPass(new RenderPass(scene,cam));comp.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth,innerHeight),.55,.8,.7));comp.addPass(new OutputPass());
addEventListener('resize',()=>{cam.aspect=innerWidth/innerHeight;cam.updateProjectionMatrix();ren.setSize(innerWidth,innerHeight);comp.setSize(innerWidth,innerHeight)});
const gc=$('grain');gc.width=gc.height=256;const gg=gc.getContext('2d');function grain(){const d=gg.createImageData(256,256);for(let i=0;i<d.data.length;i+=4){const v=Math.random()*255;d.data[i]=d.data[i+1]=d.data[i+2]=v;d.data[i+3]=255}gg.putImageData(d,0,0)}
gc.style.width=gc.style.height='100%';
function mul(a){return()=>{a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function tex(base,n,seed=1){const r=mul(seed),c=document.createElement('canvas');c.width=c.height=512;const g=c.getContext('2d');g.fillStyle=base;g.fillRect(0,0,512,512);
for(let i=0;i<n;i++){const v=r()*70|0;g.fillStyle=`rgba(${v},${v},${v},${r()*.35})`;g.fillRect(r()*512,r()*512,r()*40,r()*40)}
for(let i=0;i<18;i++){g.fillStyle='rgba(50,15,5,.22)';g.fillRect(r()*512,0,2+r()*6,r()*512)}
const t=new THREE.CanvasTexture(c);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=8;return t}
const wallM=new THREE.MeshStandardMaterial({map:tex('#3a3a36',900),roughness:.92,bumpMap:tex('#777',1200,5),bumpScale:2});
const floorM=new THREE.MeshStandardMaterial({map:tex('#25231f',1000,2),roughness:.75});floorM.map.repeat.set(10,10);
const woodM=new THREE.MeshStandardMaterial({map:tex('#4a3320',700,9),roughness:.8});
const N=13,S=4,H=3.2;let grid,free,far,start,mazeG=null,keys=[];
const solid=(px,pz)=>{const gx=Math.round(px/S),gz=Math.round(pz/S);return gx<0||gz<0||gx>=N||gz>=N||grid[gz][gx]};
const hit=(x,z,r=.4)=>solid(x+r,z)||solid(x-r,z)||solid(x,z+r)||solid(x,z-r);
function buildMaze(seed){const r=mul(seed);if(mazeG)scene.remove(mazeG);mazeG=new THREE.Group();scene.add(mazeG);grid=[];for(let y=0;y<N;y++)grid.push(Array(N).fill(1));
(function carve(x,y){grid[y][x]=0;const d=[[2,0],[-2,0],[0,2],[0,-2]].sort(()=>r()-.5);for(const[a,b]of d){const nx=x+a,ny=y+b;if(nx>0&&ny>0&&nx<N-1&&ny<N-1&&grid[ny][nx]){grid[y+b/2][x+a/2]=0;carve(nx,ny)}}})(1,1);
for(let i=0;i<10;i++){grid[1+r()*(N-2)|0][1+r()*(N-2)|0]=0}
const wg=new THREE.BoxGeometry(S,H,S);for(let y=0;y<N;y++)for(let x=0;x<N;x++)if(grid[y][x]){const m=new THREE.Mesh(wg,wallM);m.position.set(x*S,H/2,y*S);m.castShadow=m.receiveShadow=true;mazeG.add(m)}
const fl=new THREE.Mesh(new THREE.PlaneGeometry(N*S,N*S),floorM);fl.rotation.x=-Math.PI/2;fl.position.set(N*S/2-S/2,0,N*S/2-S/2);fl.receiveShadow=true;mazeG.add(fl);
const ce=fl.clone();ce.position.y=H;ce.rotation.x=Math.PI/2;mazeG.add(ce);
free=[];for(let y=0;y<N;y++)for(let x=0;x<N;x++)if(!grid[y][x])free.push([x,y]);
start=[1,1];far=[...free].sort((a,b)=>(b[0]+b[1])-(a[0]+a[1]));keys=[];
for(let i=0;i<3;i++){const[p,q]=far.splice(i*8+(r()*5|0),1)[0];const k=new THREE.Mesh(new THREE.TorusGeometry(.25,.07,12,24),new THREE.MeshStandardMaterial({color:0xffcc33,emissive:0xaa7700,emissiveIntensity:2}));
k.position.set(p*S,1,q*S);k.add(new THREE.PointLight(0xffaa22,2,6));mazeG.add(k);keys.push(k)}
for(let i=0;i<30;i++){const[p,q]=free[r()*free.length|0];const b=new THREE.Mesh(new THREE.BoxGeometry(.5+r(),.4+r()*.8,.5+r()),woodM);b.position.set(p*S+(r()-.5)*2.4,.3,q*S+(r()-.5)*2.4);b.rotation.y=r()*3;b.castShadow=b.receiveShadow=true;mazeG.add(b)}}
const LX=300,LZ=300,lob=new THREE.Group();scene.add(lob);
const lf=new THREE.Mesh(new THREE.PlaneGeometry(14,14),floorM);lf.rotation.x=-Math.PI/2;lf.position.set(LX,0,LZ);lf.receiveShadow=true;lob.add(lf);
const lc=lf.clone();lc.rotation.x=Math.PI/2;lc.position.y=3.4;lob.add(lc);
for(const[x,z,w,d]of[[0,-7,14,.4],[0,7,14,.4],[-7,0,.4,14],[7,0,.4,14]]){const m=new THREE.Mesh(new THREE.BoxGeometry(w,3.4,d),wallM);m.position.set(LX+x,1.7,LZ+z);m.receiveShadow=true;lob.add(m)}
const pages=[
['게임 방법','WASD 이동 / Shift 달리기(소음 큼)\nF 손전등 / 마우스 시점\n열쇠 3개를 모아 시작 지점으로 귀환\n괴물 "청취자"는 소리와 빛에 반응\nEnter 채팅 · V 마이크(음성채팅)'],
['게임 팁','· 달리면 청취자가 빠르게 다가온다\n· 배터리는 열쇠 근처에서 조금 충전\n· 심장박동이 빠름지면 가까이 있다\n· 정전이 나면 움직이지 말고 숭죽여라\n· 협동: 흩어지면 위험, 목소리가 가짜일 수 있다'],
['이야기 (협동)','3개월 전 폐광 지하 "하데스 관측소"와\n연락이 끊겼다. 구조탐사대 4인이 파견된다.\n연구원들은 땅속 저주파를 연구하다 사라졌다.\n발전기 퓨즈 3개를 모아 탈출하라.'],
['이야기 (싱글)','당신은 실종된 연구원의 딸, 통신 기술자.\n무전기에서 아버지의 목소리가 들려온다.\n테이프 3개를 찾아 진실을 마주하라.\n(싱글 전용 스토리 · 다른 결말)']];
let pg=0;const bc=document.createElement('canvas');bc.width=1024;bc.height=512;const bg=bc.getContext('2d'),bt=new THREE.CanvasTexture(bc);bt.colorSpace=THREE.SRGBColorSpace;
function board(){bg.fillStyle='#16251f';bg.fillRect(0,0,1024,512);bg.strokeStyle='#6b4a2a';bg.lineWidth=14;bg.strokeRect(7,7,1010,498);bg.fillStyle='#e8e4d0';bg.font='bold 52px Malgun Gothic,sans-serif';bg.fillText(pages[pg][0],50,95);
bg.font='30px Malgun Gothic,sans-serif';pages[pg][1].split('\n').forEach((l,i)=>bg.fillText(l,50,170+i*52));bg.fillStyle='#9a9';bg.font='22px sans-serif';bg.fillText(`◀ Q   ${pg+1}/${pages.length}   E ▶`,380,480);bt.needsUpdate=true}board();
const cb=new THREE.Mesh(new THREE.PlaneGeometry(8,4),new THREE.MeshStandardMaterial({map:bt,emissiveMap:bt,emissive:0xffffff,emissiveIntensity:.35}));cb.position.set(LX,1.9,LZ-6.75);lob.add(cb);
const tb=new THREE.Mesh(new THREE.BoxGeometry(2.6,.9,1.2),woodM);tb.position.set(LX,.45,LZ);tb.castShadow=tb.receiveShadow=true;lob.add(tb);
for(let i=0;i<4;i++){const b=new THREE.Mesh(new THREE.BoxGeometry(1.6,.5,.5),woodM);b.position.set(LX+(i%2?-4:4),.25,LZ+2+i*1.1);b.castShadow=true;lob.add(b)}
const ll=new THREE.PointLight(0xff9955,12,14);ll.position.set(LX,3,LZ);ll.castShadow=true;lob.add(ll);const ll2=new THREE.PointLight(0xaabbcc,3,10);ll2.position.set(LX,2.5,LZ-5);lob.add(ll2);
const lampM=new THREE.Mesh(new THREE.SphereGeometry(.15),new THREE.MeshBasicMaterial({color:0xffbb77}));lampM.position.set(LX,3.1,LZ);lob.add(lampM);
const amb=new THREE.AmbientLight(0x111118,.5);scene.add(amb);
const fe=new THREE.SpotLight(0xffeedd,60,24,.5,.5,1.5);fe.castShadow=true;fe.shadow.mapSize.set(1024,1024);cam.add(fe);fe.position.set(.2,-.2,0);const ft=new THREE.Object3D();ft.position.z=-1;cam.add(ft);fe.target=ft;
const glow=new THREE.PointLight(0xffaa55,.6,5);cam.add(glow);
const mon=new THREE.Group();const bm=new THREE.MeshStandardMaterial({color:0x060606,roughness:.25,metalness:.3});
const body=new THREE.Mesh(new THREE.CylinderGeometry(.25,.4,2.2,10),bm);body.position.y=1.5;mon.add(body);
const head=new THREE.Mesh(new THREE.SphereGeometry(.28,16,16),bm);head.scale.set(.8,1.5,.8);head.position.y=2.9;mon.add(head);
for(const s of[-1,1]){const a=new THREE.Mesh(new THREE.CylinderGeometry(.05,.04,2.4,6),bm);a.position.set(s*.45,1.4,0);a.rotation.z=s*.1;mon.add(a);
const e=new THREE.Mesh(new THREE.SphereGeometry(.05),new THREE.MeshBasicMaterial({color:0xff2200}));e.position.set(s*.1,2.95,.2);mon.add(e)}
const ml=new THREE.PointLight(0xff1100,.8,4);ml.position.y=2.9;mon.add(ml);mon.visible=false;scene.add(mon);
let AC,master,noiseGain,micStream=null;
function audio(){AC=new AudioContext();master=AC.createGain();master.gain.value=.8;master.connect(AC.destination);
for(const f of[38,39.3,55]){const o=AC.createOscillator();o.frequency.value=f;const g=AC.createGain();g.gain.value=.12;o.connect(g);g.connect(master);o.start()}
const b=AC.createBuffer(1,AC.sampleRate*2,AC.sampleRate),d=b.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;const ns=AC.createBufferSource();ns.buffer=b;ns.loop=true;
const f=AC.createBiquadFilter();f.type='lowpass';f.frequency.value=300;noiseGain=AC.createGain();noiseGain.gain.value=.05;ns.connect(f);f.connect(noiseGain);noiseGain.connect(master);ns.start()}
function thump(v=.6){if(!AC)return;const o=AC.createOscillator(),g=AC.createGain();o.frequency.setValueAtTime(70,AC.currentTime);o.frequency.exponentialRampToValueAtTime(30,AC.currentTime+.2);g.gain.setValueAtTime(v,AC.currentTime);g.gain.exponentialRampToValueAtTime(.001,AC.currentTime+.25);o.connect(g);g.connect(master);o.start();o.stop(AC.currentTime+.3)}
function scream(dur=1.2){if(!AC)return;const b=AC.createBuffer(1,AC.sampleRate*dur,AC.sampleRate),d=b.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=(Math.random()*2-1)*Math.exp(-i/d.length*2);
const s=AC.createBufferSource();s.buffer=b;const f=AC.createBiquadFilter();f.type='bandpass';f.frequency.value=1800;f.Q.value=.6;const g=AC.createGain();g.gain.value=1.4;
const o=AC.createOscillator();o.type='sawtooth';o.frequency.setValueAtTime(900,AC.currentTime);o.frequency.exponentialRampToValueAtTime(2400,AC.currentTime+dur);const og=AC.createGain();og.gain.value=.25;o.connect(og);og.connect(master);o.start();o.stop(AC.currentTime+dur);s.connect(f);f.connect(g);g.connect(master);s.start()}
function creak(){if(!AC)return;const o=AC.createOscillator(),g=AC.createGain();o.type='triangle';o.frequency.setValueAtTime(200+Math.random()*200,AC.currentTime);o.frequency.linearRampToValueAtTime(100,AC.currentTime+1.2);g.gain.value=.08;g.gain.linearRampToValueAtTime(0,AC.currentTime+1.2);o.connect(g);g.connect(master);o.start();o.stop(AC.currentTime+1.3)}
function tts(t){try{const u=new SpeechSynthesisUtterance(t);u.lang='ko-KR';u.pitch=.2;u.rate=.7;speechSynthesis.speak(u)}catch(e){}}
let on=false,yaw=0,pitch=0,k={},bat=100,fOn=true,got=0,state='menu',noise=0,monOn=false,blackout=0,msgT=0,mode='single',hb=0,step=0,typing=false;
const say=(t,s=4)=>{$('msg').textContent=t;msgT=s};
const logA=(t)=>{const d=document.createElement('div');d.textContent=t;$('log').appendChild(d);while($('log').children.length>7)$('log').firstChild.remove();setTimeout(()=>d.remove(),15000)};
let peer=null,conns=[],hostConn=null,isHost=false,remotes={},myName='탐사대'+(Math.random()*90+10|0),roomId='';
const send=(d,except)=>{if(isHost)conns.forEach(c=>c!==except&&c.open&&c.send(d));else if(hostConn&&hostConn.open)hostConn.send(d)};
function avatar(id,name){const g=new THREE.Group();const m=new THREE.MeshStandardMaterial({color:new THREE.Color().setHSL(Math.random(),.5,.4),roughness:.6});
const b=new THREE.Mesh(new THREE.CapsuleGeometry(.3,1,6,12),m);b.position.y=.9;b.castShadow=true;g.add(b);const l=new THREE.PointLight(0xffeedd,3,6);l.position.set(0,1.4,.5);g.add(l);
const c=document.createElement('canvas');c.width=256;c.height=64;const x=c.getContext('2d');x.fillStyle='#fff';x.font='bold 36px sans-serif';x.textAlign='center';x.fillText(name,128,44);
const s=new THREE.Sprite(new THREE.SpriteMaterial({map:new THREE.CanvasTexture(c),transparent:true}));s.position.y=2.1;s.scale.set(1.6,.4,1);g.add(s);scene.add(g);remotes[id]={g,name};return remotes[id]}
function playVoice(s){const a=new Audio();a.srcObject=s;a.play().catch(()=>{});logA('🎤 음성 연결됨')}
function hookConn(c){conns.push(c);c.on('open',()=>{logA('✔ 플레이어 입장');if(micStream&&peer)peer.call(c.peer,micStream);updLob()});
c.on('data',d=>handle(d,c));c.on('close',()=>{const r=remotes[c.peer];if(r){scene.remove(r.g);delete remotes[c.peer]}conns=conns.filter(x=>x!==c);updLob()})}
function mkPeer(cb){peer=new Peer();peer.on('open',cb);peer.on('call',call=>{call.answer(micStream||undefined);call.on('stream',playVoice)});peer.on('error',e=>logA('네트워크 오류: '+e.type))}
function hostRoom(){if(peer)return;isHost=true;mkPeer(id=>{roomId=id;logA('방 코드: '+id);updLob()});peer.on('connection',hookConn)}
function joinRoom(code){if(peer||!code)return;isHost=false;mkPeer(()=>{hostConn=peer.connect(code,{reliable:true});hostConn.on('open',()=>{logA('✔ 방 입장 완료');roomId=code;if(micStream)peer.call(code,micStream);updLob()});hostConn.on('data',d=>handle(d,hostConn));hostConn.on('close',()=>logA('호스트 연결 종료'))})}
function handle(d,c){if(d.t==='pos'){const r=remotes[d.id]||avatar(d.id,d.n);r.g.position.set(d.x,0,d.z);r.g.rotation.y=d.yaw;if(isHost)send(d,c)}
else if(d.t==='chat'){logA(d.n+': '+d.m);if(isHost)send(d,c)}
else if(d.t==='start'){startGame('coop',d.seed)}
else if(d.t==='got'){takeKey(d.i,true)}
else if(d.t==='mon'){mon.position.set(d.x,0,d.z);monOn=d.on;mon.visible=d.on}
else if(d.t==='over'){die(true)}else if(d.t==='win'){win(true)}}
async function mic(){if(micStream)return;try{micStream=await navigator.mediaDevices.getUserMedia({audio:true});logA('🎤 마이크 켜짐');if(peer){const targets=isHost?conns.map(c=>c.peer):(hostConn?[hostConn.peer]:[]);targets.forEach(p=>peer.call(p,micStream))}}catch(e){logA('마이크 사용 불가')}}
function updLob(){const n=Object.keys(remotes).length+1;$('lob').innerHTML=`<b>대기실</b> — 접속 ${n}명 ${roomId?`<br>방 코드: <b>${roomId}</b>`:''}<br>[1] 싱글 시작(싱글 전용 스토리)<br>[2] 방 만들기(호스트) ${isHost?'· [3] 협동 시작':''}<br>[4] 방 입장(코드 입력) · [V] 마이크<br>[Q/E] 칠판 넘기기 · Enter 채팅`}
const storySingle=['테이프 1: "…딸아, 이 소리를 듣고 있다면 오지 마라."','테이프 2: "소리가 나를 부르고 있어. 벌써 내 목소리가 아니야."','테이프 3: "나는 이미… 청취자가 됐단다. 달려라."'];
const storyCoop=['퓨즈 1/3 — 일지: "벽 너머에서 누군가 숨을 쉬고 있다."','퓨즈 2/3 — 무전기: "…대원들, 방금 누가 말했지?"','퓨즈 3/3 — 발전기 가동. 엘리베이터로 달려라!'];
function startGame(m,seed){mode=m;buildMaze(seed);state='play';lob.visible=false;$('lob').style.display='none';got=0;bat=100;monOn=false;mon.visible=false;blackout=0;
cam.position.set(start[0]*S+(isHost?0:.5),1.6,start[1]*S);$('menu').style.display='none';say(m==='coop'?'퓨즈 3개를 찾아 시작 지점으로 귀환하라. 목소리를 조심하라.':'아버지의 테이프 3개를 찾아라.',6);if(m==='single')tts('아빠, 어디 있어요?')}
function takeKey(i,remote){const kk=keys[i];if(!kk||!kk.visible)return;kk.visible=false;got++;thump(.8);bat=Math.min(100,bat+30);if(!remote&&mode==='coop')send({t:'got',i});
const st=mode==='coop'?storyCoop:storySingle;say(st[got-1],6);if(mode==='single')tts(st[got-1].split('"')[1]||'');
if(got===1&&!(mode==='coop'&&!isHost)){monOn=true;mon.visible=true;const c=far[0];mon.position.set(c[0]*S,0,c[1]*S)}
if(got===2)setTimeout(jump,1200);if(got===3)setTimeout(()=>{scream(.8);creak()},900)}
function jump(){scream();blackout=1.6;mon.visible=true;let d=3;while(d>1&&hit(cam.position.x-Math.sin(yaw)*d,cam.position.z-Math.cos(yaw)*d,.6))d-=.5;
mon.position.set(cam.position.x-Math.sin(yaw)*d,0,cam.position.z-Math.cos(yaw)*d);mon.lookAt(cam.position.x,0,cam.position.z);$('red').style.opacity=.6;setTimeout(()=>$('red').style.opacity=0,200);
if(!(mode==='coop'&&!isHost))setTimeout(()=>{const c=free[Math.random()*free.length|0];mon.position.set(c[0]*S,0,c[1]*S)},1700)}
function die(remote){if(state!=='play')return;state='dead';if(!remote)send({t:'over'});scream(2);$('red').style.opacity=1;document.exitPointerLock();
$('menu').innerHTML='<h1>YOU DIED</h1><p>청취자가 당신을 찾았다.</p><p>클릭하여 대기실로</p>';$('menu').style.display='flex';setTimeout(()=>$('red').style.opacity=0,800)}
function win(remote){if(state!=='play')return;state='win';if(!remote)send({t:'win'});document.exitPointerLock();scream(.4);
$('menu').innerHTML='<h1 style="color:#4a4">ESCAPED</h1><p>'+(mode==='single'?'아버지의 목소리는 끝내 돌아오지 않았다. 무전기에서 아직 숨소리가 들린다…':'탐사대는 탈출했다. 하지만 누군가의 목소리가 아직 무전기에서 들린다…')+'</p><p>클릭하여 대기실로</p>';$('menu').style.display='flex'}
function goLobby(){state='lobby';lob.visible=true;mon.visible=false;monOn=false;cam.position.set(LX,1.6,LZ+5);yaw=0;$('lob').style.display='block';updLob();$('menu').style.display='none'}
$('menu').onclick=()=>{ren.domElement.requestPointerLock();if(!AC)audio();AC.resume();if(state==='menu'||state==='dead'||state==='win')goLobby();else $('menu').style.display='none'};
document.addEventListener('pointerlockchange',()=>{on=document.pointerLockElement===ren.domElement;if(!on&&!typing&&(state==='play'||state==='lobby')){$('menu').innerHTML='<h1>일시정지</h1><p>클릭하여 계속</p>';$('menu').style.display='flex'}});
addEventListener('mousemove',e=>{if(!on)return;yaw-=e.movementX*.0022;pitch=R.clamp(pitch-e.movementY*.0022,-1.4,1.4)});
addEventListener('keydown',e=>{
if(e.code==='Enter'){const c=$('chat');if(!typing){if(state==='menu')return;typing=true;c.style.display='block';document.exitPointerLock();c.focus()}else{const m=c.value.trim();if(m){logA(myName+': '+m);send({t:'chat',n:myName,m})}c.value='';c.style.display='none';typing=false;c.blur();ren.domElement.requestPointerLock()}e.preventDefault();return}
if(typing)return;k[e.code]=1;
if(e.code==='KeyF'){fOn=!fOn;thump(.1)}
if(state==='lobby'){if(e.code==='KeyE'){pg=(pg+1)%pages.length;board()}if(e.code==='KeyQ'){pg=(pg+pages.length-1)%pages.length;board()}
if(e.code==='Digit1'){mode='single';startGame('single',Math.random()*1e9|0)}
if(e.code==='Digit2')hostRoom();
if(e.code==='Digit3'&&isHost&&peer){const seed=Math.random()*1e9|0;send({t:'start',seed});startGame('coop',seed)}
if(e.code==='Digit4'){document.exitPointerLock();const c=prompt('방 코드 입력');ren.domElement.requestPointerLock();if(c)joinRoom(c.trim())}
if(e.code==='KeyV')mic()}});
addEventListener('keyup',e=>k[e.code]=0);
const clock=new THREE.Clock();let netT=0,gT=0;
function loop(){requestAnimationFrame(loop);const dt=Math.min(clock.getDelta(),.05),t=clock.elapsedTime;
if((state==='play'||state==='lobby')&&on){const run=k.ShiftLeft&&(bat>0||state==='lobby');const sp=run?5:2.6;const fx=(k.KeyW?1:0)-(k.KeyS?1:0),sx=(k.KeyD?1:0)-(k.KeyA?1:0);const l=Math.hypot(fx,sx)||1;
const dx=(-Math.sin(yaw)*fx+Math.cos(yaw)*sx)/l*sp*dt,dz=(-Math.cos(yaw)*fx-Math.sin(yaw)*sx)/l*sp*dt;
const blocked=(x,z)=>state==='lobby'?(Math.abs(x-LX)>6.4||Math.abs(z-LZ)>6.4||(Math.abs(x-LX)<1.6&&Math.abs(z-LZ)<1)):hit(x,z);
if(!blocked(cam.position.x+dx,cam.position.z))cam.position.x+=dx;if(!blocked(cam.position.x,cam.position.z+dz))cam.position.z+=dz;
const mv=Math.hypot(dx,dz)>0;noise=R.lerp(noise,mv?(run?1:.35):0,.1);if(mv){step+=dt*(run?9:5);cam.position.y=1.6+Math.sin(step)*.04}
if(fOn&&state==='play')bat=Math.max(0,bat-dt*.9)}
cam.rotation.set(pitch,yaw,0,'YXZ');
const flick=fOn&&(bat>0||state==='lobby')?(bat<25&&state==='play'?(Math.random()<.2?0:1):1)*(Math.random()<.01?.1:1):0;fe.intensity=60*flick;glow.intensity=.5*flick;
if(blackout>0){blackout-=dt;fe.intensity=0;glow.intensity=0}
netT+=dt;if(netT>.05&&peer&&(isHost?conns.length:hostConn)&&(state==='play'||state==='lobby')){netT=0;send({t:'pos',id:peer.id,n:myName,x:cam.position.x,z:cam.position.z,yaw})}
if(state==='lobby'){ll.intensity=12*(Math.random()<.015?.3:1)}
if(state==='play'){
keys.forEach((kk,i)=>{if(!kk.visible)return;kk.rotation.y+=dt*2;if(kk.position.distanceTo(cam.position)<1.4)takeKey(i,false)});
const net=mode==='coop'&&!isHost;
const targets=[cam.position,...Object.values(remotes).map(r=>r.g.position)];
let near=cam.position,nd=1e9;if(!net)for(const p of targets){const d=Math.hypot(p.x-mon.position.x,p.z-mon.position.z);if(d<nd){nd=d;near=p}}
if(monOn&&!net){const sp=1.6+got*.9+noise*1.8;const dir=new THREE.Vector3(near.x-mon.position.x,0,near.z-mon.position.z);const d=dir.length();dir.normalize();
const s2=blackout>0?0:sp*(d>14&&noise<.2?.4:1);const nx=mon.position.x+dir.x*s2*dt,nz=mon.position.z+dir.z*s2*dt;
if(!hit(nx,mon.position.z,.5))mon.position.x=nx;else mon.position.z+=Math.sign(dir.z||1)*s2*dt*.8;if(!hit(mon.position.x,nz,.5))mon.position.z=nz;else mon.position.x+=Math.sign(dir.x||1)*s2*dt*.8;
mon.lookAt(near.x,0,near.z);gT+=dt;if(gT>.05&&mode==='coop'){gT=0;send({t:'mon',x:mon.position.x,z:mon.position.z,on:true})}}
if(monOn){mon.lookAt(cam.position.x,0,cam.position.z);mon.position.y=Math.sin(t*3)*.05;head.rotation.z=Math.sin(t*9)*.15;
const dist=mon.position.distanceTo(cam.position);if(dist<1.1&&blackout<=0)die(false);
const prox=R.clamp(1-dist/14,0,1);hb-=dt*(1+prox*2.5);if(hb<=0&&prox>.05){thump(.2+prox*.7);setTimeout(()=>thump(.15+prox*.5),180);hb=1.1-prox*.7}
noiseGain.gain.value=.04+prox*.25;mon.visible=dist<18||Math.random()<.02;if(Math.random()<dt*.15)creak()}
if(got===3&&Math.hypot(cam.position.x-start[0]*S,cam.position.z-start[1]*S)<2)win(false);
if(Math.random()<dt*.02)amb.intensity=Math.random()<.5?.1:.5;
$('hud').innerHTML=`배터리 ${bat|0}% · ${mode==='coop'?'퓨즈':'테이프'} ${got}/3 · 소음 ${'▮'.repeat(noise*8|0)}`;if(msgT>0){msgT-=dt;if(msgT<=0)$('msg').textContent=''}}
else if(state==='lobby'){$('hud').innerHTML='';if(msgT>0){msgT-=dt;if(msgT<=0)$('msg').textContent=''}}
if(Math.random()<.3)grain();
comp.render()}
loop();
