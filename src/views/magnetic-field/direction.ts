import { Quaternion, Vector3 } from 'three';

export type CameraAxes = {right: Vector3, up: Vector3, front: Vector3};

// Coordinates are in the camera frame. The visible hemisphere faces the viewer.
function trackball(svg: SVGSVGElement, event: PointerEvent) {
  const box = svg.getBoundingClientRect();
  const x = (event.clientX - box.left - box.width/2) * 108 / (box.width*43);
  const y = (box.top + box.height/2 - event.clientY) * 108 / (box.height*43);
  return new Vector3(x,y,Math.sqrt(Math.max(0,1-x*x-y*y))).normalize();
}

export function directionControl(svg: SVGSVGElement, select: HTMLSelectElement, presets: Map<string,Vector3>,
  color: string, axes: () => CameraAxes, changed: () => void) {
  let value = presets.get(select.value)!.clone();
  const custom = new Option('Custom','custom');
  custom.disabled = true;
  select.add(custom);
  select.addEventListener('change', () => { value.copy(presets.get(select.value)!); render(); });
  const gradient = svg.id + '-light';
  svg.innerHTML = `<defs><radialGradient id="${gradient}" cx="34%" cy="28%" r="80%">
    <stop stop-color="#f8fcfa"/><stop offset="1" stop-color="#c1d5d0"/></radialGradient></defs>
    <circle r="43" fill="url(#${gradient})" stroke="#8ba59d"/>
    <path class="meridians" fill="none" stroke="#9eb6af" stroke-width=".8"/>
    <g class="axis-labels" fill="#46625b" font-size="8" text-anchor="middle" dominant-baseline="middle"></g>
    <g stroke="${color}" stroke-linecap="round" stroke-linejoin="round" stroke-width="3">
      <path class="shaft" fill="none"/><path class="head" fill="none"/><circle class="tip" r="3" fill="white"/></g>`;
  const grid = svg.querySelector('.meridians')!, labels = svg.querySelector('.axis-labels')!;
  const shaft = svg.querySelector('.shaft')!, head = svg.querySelector('.head')!, tip = svg.querySelector('.tip')!;
  function render() {
    const {right,up,front} = axes();
    let lines = '', names = '';
    for (const [a,b,name] of [['+X','+Y','X'],['+Y','+Z','Y'],['+Z','+X','Z']] as const) {
      const first = presets.get(a)!, second = presets.get(b)!;
      let penDown = false;
      for (let i=0; i<=64; i++) {
        const angle = i*Math.PI/32;
        const p = first.clone().multiplyScalar(Math.cos(angle)).addScaledVector(second,Math.sin(angle));
        if (p.dot(front) < 0) { penDown = false; continue; }
        lines += (penDown ? 'L' : 'M') + (43*p.dot(right)).toFixed(2) + ' ' + (-43*p.dot(up)).toFixed(2);
        penDown = true;
      }
      names += `<text x="${49*first.dot(right)}" y="${-49*first.dot(up)}">${name}</text>`;
    }
    grid.setAttribute('d',lines);
    labels.innerHTML = names;
    const x = 43*value.dot(right), y = -43*value.dot(up);
    const length = Math.hypot(x,y), back = value.dot(front)<0;
    shaft.setAttribute('d',`M0 0 L${x} ${y}`);
    shaft.setAttribute('stroke-dasharray',back ? '3 4' : 'none');
    const k = Math.min(7/Math.max(length,.01),.45);
    head.setAttribute('d',`M${x-k*x-k*y*.6} ${y-k*y+k*x*.6} L${x} ${y} L${x-k*x+k*y*.6} ${y-k*y-k*x*.6}`);
    tip.setAttribute('cx',String(x)); tip.setAttribute('cy',String(y));
    tip.setAttribute('fill',back ? 'white' : color);
    const components = value.toArray().map(n => n.toFixed(2)).join(', ');
    svg.setAttribute('aria-label',`${select.labels?.[0]?.textContent}, X Y Z components ${components}`);
  }
  function rotate(q: Quaternion) {
    const {right,up,front} = axes();
    const local = new Vector3(value.dot(right),value.dot(up),value.dot(front)).applyQuaternion(q);
    value.copy(right).multiplyScalar(local.x).addScaledVector(up,local.y).addScaledVector(front,local.z).normalize();
    select.value = 'custom';
    render(); changed();
  }
  let drag: {id:number, previous:Vector3} | undefined;
  svg.onpointerdown = e => {
    if (drag || e.button !== 0) return;
    drag = {id:e.pointerId,previous:trackball(svg,e)};
    svg.setPointerCapture(e.pointerId);
  };
  svg.onpointermove = e => {
    if (drag?.id !== e.pointerId) return;
    const next = trackball(svg,e);
    if (next.distanceToSquared(drag.previous)<1e-12) return;
    rotate(new Quaternion().setFromUnitVectors(drag.previous,next));
    drag.previous = next;
  };
  svg.onlostpointercapture = () => { drag = undefined; };
  svg.onkeydown = e => {
    const turns: Record<string,Vector3> = {ArrowRight:new Vector3(0,1,0),ArrowLeft:new Vector3(0,-1,0),
      ArrowUp:new Vector3(-1,0,0),ArrowDown:new Vector3(1,0,0)};
    if (!turns[e.key]) return;
    e.preventDefault(); rotate(new Quaternion().setFromAxisAngle(turns[e.key],Math.PI/36));
  };
  render();
  return {value,render};
}
