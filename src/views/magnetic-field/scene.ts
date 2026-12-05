import { directionControl } from './direction.ts';
import { Box3, Vector3 } from 'three';

const canvas = document.querySelector('canvas')!;
const ctx = canvas.getContext('2d')!;
const fieldSelect = document.querySelector<HTMLSelectElement>('#field')!;
const launchSelect = document.querySelector<HTMLSelectElement>('#launch')!;
const play = document.querySelector<HTMLButtonElement>('#play')!;
const directions = new Map<string, Vector3>([['tilt', new Vector3(1, 0, .35).normalize()]]);
for (const [axis, unit] of [['X', [1,0,0]], ['Y', [0,1,0]], ['Z', [0,0,1]]] as const) {
  for (const sign of [1,-1]) {
    const name = (sign === 1 ? '+' : '−') + axis;
    directions.set(name, new Vector3(...unit).multiplyScalar(sign));
    for (const select of [fieldSelect, launchSelect]) select.add(new Option(name, name));
  }
}
fieldSelect.value = '+Z';

let field = new Vector3(), parallel = new Vector3(), transverse = new Vector3(), bend = new Vector3();
let charge = 1, duration = 0, time = 0;
let path: Vector3[] = [];
const center = new Vector3();
let scale = 1, width = 0, height = 0;
const homeYaw = .36, homePitch = -.55;
let yaw = homeYaw, pitch = homePitch;
function cameraAxes() {
  const right = new Vector3(Math.cos(yaw),-Math.sin(yaw),0);
  const up = new Vector3(-Math.sin(pitch)*Math.sin(yaw),-Math.sin(pitch)*Math.cos(yaw),Math.cos(pitch));
  return {right, up, front:right.clone().cross(up)};
}
const fieldInput = directionControl(document.querySelector<SVGSVGElement>('#field-globe')!,fieldSelect,directions,'#196783',cameraAxes,configure);
const launchInput = directionControl(document.querySelector<SVGSVGElement>('#launch-globe')!,launchSelect,directions,'#9b5b03',cameraAxes,configure);
function redrawCamera() {
  fieldInput.render(); launchInput.render(); draw();
}
let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
play.textContent = playing ? 'Pause' : 'Play';

// With |q|B/m = 1, the perpendicular velocity rotates one radian per time unit.
function position(t: number) {
  return parallel.clone().multiplyScalar(t)
    .addScaledVector(transverse, Math.sin(t)).addScaledVector(bend, 1 - Math.cos(t));
}
function configure() {
  field = fieldInput.value;
  const launch = launchInput.value;
  charge = Number(document.querySelector<HTMLInputElement>('[name=charge]:checked')!.value);
  parallel = field.clone().multiplyScalar(launch.dot(field));
  transverse = launch.clone().sub(parallel);
  bend = transverse.clone().cross(field).multiplyScalar(charge);
  const straight = transverse.lengthSq() < 1e-10;
  const circle = parallel.lengthSq() < 1e-10;
  duration = straight ? 4 : circle ? 2 * Math.PI : Math.min(3.6 * Math.PI, 4 / parallel.length());
  path = Array.from({length: 241}, (_, i) => position(duration * i / 240));
  new Box3().setFromPoints(path).getCenter(center);
  document.querySelector('#motion')!.textContent = straight ? 'Straight line' : circle ? 'Circular motion' : 'Helical motion';
  document.querySelector('#reason')!.textContent = straight ? 'Motion along the field produces zero magnetic force.' : circle
    ? 'The force turns the particle at constant speed in a plane perpendicular to the field.'
    : 'The field turns the sideways motion while the particle keeps moving along the field.';
  time = 0;
  draw();
}
function project(v: Vector3) {
  const horizontal = Math.cos(yaw)*v.x - Math.sin(yaw)*v.y;
  const depth = Math.sin(yaw)*v.x + Math.cos(yaw)*v.y;
  return [width/2 + scale*horizontal, height/2 + 12 - scale*(Math.cos(pitch)*v.z - Math.sin(pitch)*depth)];
}
function line(points: number[][], color: string, weight: number) {
  ctx.beginPath();
  points.forEach(([x,y], i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
  ctx.strokeStyle = color;
  ctx.lineWidth = weight;
  ctx.stroke();
}
function arrow(start: Vector3, delta: Vector3, color: string, weight: number, head: number) {
  const a = project(start), b = project(start.clone().add(delta));
  const dx = b[0]-a[0], dy = b[1]-a[1], length = Math.hypot(dx,dy);
  if (length < 1) return;
  const ux = dx/length, uy = dy/length, h = Math.min(head, length*.45);
  line([a,b], color, weight);
  line([[b[0]-h*ux-h*.5*uy,b[1]-h*uy+h*.5*ux],b,
    [b[0]-h*ux+h*.5*uy,b[1]-h*uy-h*.5*ux]], color, weight);
}
function draw() {
  if (!width || !path.length) return;
  ctx.clearRect(0,0,width,height);
  scale = Math.min(width*.82, Math.max(100,height-120)) / 5.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const reference = Math.abs(field.z) < .9 ? new Vector3(0,0,1) : new Vector3(1,0,0);
  const lateral = field.clone().cross(reference).normalize();
  const across = lateral.clone().cross(field);
  for (const i of [-1,0,1]) for (const j of [-1,0,1]) {
    const base = lateral.clone().multiplyScalar(i*1.35).addScaledVector(across,j*1.35);
    for (const k of [-1.9,-.6,.7]) {
      arrow(base.clone().addScaledVector(field,k),field.clone().multiplyScalar(1.05),'#487784',1.25,5);
    }
  }
  const route = path.map(p => project(p.clone().sub(center)));
  line(route,'#91b6ab',1.8);
  const particle = position(time).sub(center), point = project(particle);
  line([...route.slice(0,Math.floor(time/duration*240)+1),point],'#c0f7df',3);
  const velocity = parallel.clone().addScaledVector(transverse,Math.cos(time)).addScaledVector(bend,Math.sin(time));
  const force = velocity.clone().cross(field).multiplyScalar(charge);
  arrow(particle,velocity.multiplyScalar(.82),'#ffc96a',3,8);
  arrow(particle,force.multiplyScalar(.82),'#ff91a4',3,8);
  ctx.fillStyle = '#d9ffec';
  ctx.beginPath(); ctx.arc(point[0],point[1],8,0,2*Math.PI); ctx.fill();
  ctx.fillStyle = '#173c37';
  ctx.font = 'bold 13px system-ui'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(charge > 0 ? '+' : '−',point[0],point[1]);
  // The axis key uses the same camera as the trajectory.
  const origin = project(new Vector3());
  for (const axis of ['X','Y','Z']) {
    const end = project(directions.get('+'+axis)!);
    const dx = (end[0]-origin[0])/scale, dy = (end[1]-origin[1])/scale;
    const x = width-37, y = 39;
    line([[x,y],[x+dx*18,y+dy*18]],'#9bbbbe',1.3);
    ctx.fillStyle = '#bcd0d3'; ctx.font = '10px system-ui'; ctx.fillText(axis,x+dx*26,y+dy*26);
  }
}
document.querySelector('.settings')!.addEventListener('change',configure);
play.onclick = () => { playing = !playing; play.textContent = playing ? 'Pause' : 'Play'; };
document.querySelector('#restart')!.addEventListener('click',() => { time = 0; draw(); });
document.querySelector('#camera')!.addEventListener('click',() => { yaw = homeYaw; pitch = homePitch; redrawCamera(); });
function orbit(dx: number, dy: number) {
  yaw += dx; pitch = Math.max(-1.54,Math.min(1.54,pitch+dy)); redrawCamera();
}
let drag: {id:number, x:number, y:number} | undefined;
canvas.onpointerdown = e => {
  if (drag || e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId); drag = {id:e.pointerId,x:e.clientX,y:e.clientY};
};
canvas.onpointermove = e => {
  if (drag?.id !== e.pointerId) return;
  orbit((drag.x-e.clientX)*.009,(drag.y-e.clientY)*.009);
  drag.x = e.clientX; drag.y = e.clientY;
};
canvas.onlostpointercapture = () => { drag = undefined; };
canvas.onkeydown = e => {
  const turns: Record<string,number[]> = {ArrowLeft:[-.12,0],ArrowRight:[.12,0],ArrowUp:[0,.12],ArrowDown:[0,-.12]};
  if (turns[e.key]) { e.preventDefault(); orbit(turns[e.key][0],turns[e.key][1]); }
};
new ResizeObserver(() => {
  width = canvas.clientWidth; height = canvas.clientHeight;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width*ratio); canvas.height = Math.round(height*ratio);
  ctx.setTransform(ratio,0,0,ratio,0,0); draw();
}).observe(canvas);
configure();
let previous = 0;
function animate(now: number) {
  if (playing && previous) { time = (time + Math.min(now-previous,80)*.0015) % duration; draw(); }
  previous = now;
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);
