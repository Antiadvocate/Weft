import type { SaveState, Site, WorldState, Sense } from "./types";
import { minutesOfDay } from "./time";
import { words } from "./text";

export const terrain = ["open", "road", "water", "hill", "building", "room"] as const;
export const doors = ["open", "closed", "locked"] as const;
export const real = (w: WorldState) => Object.values(w.places ?? {}).filter(p => p.id !== "loc_offscene");
export const key = (s: unknown) => typeof s === "string" ? s.trim().toLowerCase() : "";
export function placeAt(w: WorldState, ref?: string) {
  const k = key(ref);
  return k ? real(w).find(p => p.id === ref || key(p.name) === k) : undefined;
}
export function actor(s: SaveState, ref?: string) {
  const k = key(ref);
  return k && Object.keys(s.characters).find(id => id === ref || key(s.characters[id].name) === k);
}
function guess(name: string): Site["kind"] {
  const tokens = words(key(name));
  for (const [kind, names] of [
    ["room","room bedroom kitchen cellar office chamber"],
    ["building","house hall tower tavern church cottage cabin inn"],
    ["road","road path track alley street"], ["hill","hill mountain ridge rise"],
    ["water","river marsh sea lake bay"]
  ] as const) if (names.split(" ").some(t => tokens.includes(t))) return kind;
  return "open";
}

export const metres = (a: Site, b: Site) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
export function setSite(w: WorldState, id: string, input: Partial<Site>, manual = false) {
  const p = placeAt(w,id);
  if (!p) return;
  const old = p.site;
  const i = real(w).findIndex(q => q.id === id);
  const at = (n: unknown, fallback: number) => typeof n === "number" && Number.isFinite(n) ? Math.max(-1e7,Math.min(1e7,n)) : fallback;
  const kind = input.kind && terrain.includes(input.kind) ? input.kind : old?.kind ?? guess(p.name);
  const parent = placeAt(w, input.parent ?? old?.parent);
  const chain = new Set([id]);
  for (let q = parent; q; q = placeAt(w,q.site?.parent)) {
    if (chain.has(q.id)) return;
    chain.add(q.id);
  }
  const base = parent?.site;
  const placed = Number.isFinite(input.x) && Number.isFinite(input.z);
  const links = Array.isArray(input.links) ? input.links : old?.links ?? [];
  const owner = input.owner ?? old?.owner;
  const light = input.light ?? old?.light;
  const door = input.door ?? old?.door;
  const noisy = input.noisy ?? old?.noisy;
  const radius = Math.sqrt(i)*240;
  p.site = {
    x: at(input.x,old?.x ?? (base ? base.x + 6 : Math.round(radius*Math.cos(i*2.4)))),
    z: at(input.z,old?.z ?? (base ? base.z + 6 : Math.round(radius*Math.sin(i*2.4)))),
    y: at(input.y,old?.y ?? base?.y ?? (kind === "hill" ? 12 : 0)),
    kind, parent:parent?.id, owner:key(owner) ? owner!.trim().slice(0,80) : undefined,
    door:door && doors.includes(door) ? door : kind === "room" || kind === "building" ? "closed" : undefined,
    light:light === "dark" || light === "lit" ? light : undefined, noisy:noisy === true,
    links:[...new Set(links.slice(0,40).map(l => placeAt(w,l)?.id).filter((v): v is string => !!v && v !== id))],
    estimated:!manual && !placed && (old?.estimated ?? true),
  };
}

// Never move an existing point when another place is discovered.
export function survey(w: WorldState) {
  for (const p of real(w)) if (!p.site || !Number.isFinite(p.site.x) || !Number.isFinite(p.site.z) ||
    !Number.isFinite(p.site.y) || !Array.isArray(p.site.links)) setSite(w,p.id,{});
}
export function roads(w: WorldState) {
  const graph = new Map<string, Map<string,number>>();
  const connect = (a:string,b:string,n:number) => {
    if (!graph.has(a)) graph.set(a,new Map());
    graph.get(a)!.set(b,n);
  };
  for (const p of real(w)) {
    const a = p.site;
    if (!a) continue;
    for (const id of [...a.links,a.parent]) {
      const b = id && w.places[id]?.site;
      if (!b || !id) continue;
      const cost = Math.max(1,Math.ceil(metres(a,b)/75 + Math.abs(a.y-b.y)/10));
      connect(p.id,id,cost); connect(id,p.id,cost);
    }
  }
  for (const d of w.distances ?? []) {
    const a = placeAt(w,d.from), b = placeAt(w,d.to);
    if (!a || !b || !(d.minutes >= 0)) continue;
    connect(a.id,b.id,d.minutes); connect(b.id,a.id,d.minutes);
  }
  return graph;
}
export function route(w: WorldState, from: string, to: string, traveller?: string, name?: string) {
  const a = placeAt(w,from), b = placeAt(w,to);
  if (!a?.site || !b?.site) return undefined;
  if (a === b) return 0;
  const permitted = (id:string) => {
    const p = w.places[id]?.site;
    return !traveller || p?.door !== "locked" || (!!p.owner && [key(traveller),key(name)].includes(key(p.owner)));
  };
  if (!permitted(b.id)) return Infinity;
  const graph = roads(w);
  const queue = new Map([[a.id,0]]), done = new Set<string>();
  while (queue.size) {
    let [id,n] = [...queue].sort((x,y)=>x[1]-y[1])[0];
    queue.delete(id); done.add(id);
    if (id === b.id) return n;
    for (const [next,cost] of graph.get(id) ?? []) {
      if (!done.has(next) && permitted(next) && n+cost < (queue.get(next) ?? Infinity)) queue.set(next,n+cost);
    }
  }
  if (a.site.parent || b.site.parent || (graph.has(a.id) && graph.has(b.id))) return Infinity;
  if (a.site.estimated || b.site.estimated) return undefined;
  return Math.max(1,Math.ceil(metres(a.site,b.site)/65));
}

export function perceive(w: WorldState, source: string, listener: string, sense: Sense): "near"|"far"|undefined {
  const a = w.places[source]?.site, b = w.places[listener]?.site;
  if (!a || !b || sense === "private") return;
  const hour = minutesOfDay(w.current_time)/60;
  const dark = a.light === "dark" || (!a.light && (hour < 6 || hour >= 20));
  const sound = sense === "speech" || sense === "shout";
  if (source === listener) return sound || a.light !== "dark" ? "near" : undefined;
  if (a.estimated || b.estimated) return;
  const d = metres(a,b);
  // The door to the street stays outside a conversation between a room and its parent.
  const boundaries = a.parent===listener ? [a] : b.parent===source ? [b] : [a,b];
  const walls = boundaries.filter(p=>p.door && p.door !== "open").length;
  const weather = key(w.weather);
  if (sound) {
    const range = (sense === "speech" ? 10 : 100) / (a.noisy || b.noisy || weather.includes("storm") ? 3 : 1);
    if (d > range / Math.pow(5,walls) || (walls && sense === "speech")) return;
    return walls || d > 24 ? "far" : "near";
  }
  if (walls || ((a.parent || b.parent) && a.parent !== listener && b.parent !== source)) return;
  const range = sense === "landmark" ? 600 : 28;
  if (d > range * (dark ? .1 : 1) * (weather.includes("fog") ? .15 : weather.includes("rain") ? .6 : 1)) return;
  const dx = b.x-a.x, dz = b.z-a.z;
  for (const p of real(w)) {
    const c = p.site;
    if (!c || c.estimated || c === a || c === b || !["building","hill"].includes(c.kind)) continue;
    const t = ((c.x-a.x)*dx+(c.z-a.z)*dz)/(dx*dx+dz*dz || 1);
    if (t<=0 || t>=1 || Math.hypot(a.x+t*dx-c.x,a.z+t*dz-c.z)>6) continue;
    if (c.y+(c.kind==="building"?6:0) > a.y+1.7+t*(b.y-a.y)) return;
  }
  return d > 28 ? "far" : "near";
}
