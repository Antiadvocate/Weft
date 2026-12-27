import React, { useState } from "react";
import { api, type ClientSave } from "../lib/api";
import { doors, metres, perceive, real, roads, route, terrain } from "../engine/geography";
import { absMinutes } from "../engine/time";
import type { Site } from "../engine/types";

type Props = {save:ClientSave; onSave?:(s:ClientSave)=>void};
const btn="btn btn-ghost text-xs";
const field="field w-full min-w-0 text-xs";
const gold="#ffda93";

export default function Relief({save,onSave}:Props){
  const w=save.world;
  const [focus,select]=useState(w.player_location);
  const [bearing,rotate]=useState(0);
  const [zoom,setZoom]=useState(1);
  const [interior,enter]=useState("");
  const [person,pick]=useState("");
  const [busy,wait]=useState(false);
  const [error,report]=useState("");
  const places=real(w).filter(p=>p.site);
  const here=w.places[w.player_location];
  const p=places.find(q=>q.id===focus) ?? here;
  if(!p?.site || !here?.site)return null;
  const a=p.site;
  const go=(id:string)=>{
    select(id);
    enter(w.places[id].site?.parent ?? "");
    setZoom(1);
    report("");
  };
  const run=async(fn:()=>Promise<ClientSave>)=>{
    wait(true);report("");
    try{onSave?.(await fn());pick("");}
    catch(e){report(String(e));}
    finally{wait(false);}
  };
  const points=places.filter(q=>q===p || (interior ? q.id===interior || q.site?.parent===interior : !q.site?.parent));
  const center=zoom===1 ? points.reduce((c,q)=>({
    x:c.x+q.site!.x/points.length,z:c.z+q.site!.z/points.length,y:c.y+q.site!.y/points.length
  }),{x:0,y:0,z:0}) : a;
  const scale=zoom*132/Math.max(4,...points.map(q=>Math.hypot(q.site!.x-center.x,q.site!.z-center.z,q.site!.y-center.y)));
  const angle=bearing*Math.PI/4, cs=Math.cos(angle), sn=Math.sin(angle);
  function project(s:Site){
    const dx=s.x-center.x,dz=s.z-center.z;
    const depth=(dz*cs+dx*sn)*scale;
    const h=(s.y-center.y)*scale;
    return {x:200+(dx*cs-dz*sn)*scale, y:145+depth*.62-h*.785,depth:depth*.785+h*.62,h};
  }
  const graph=roads(w);
  const markers=points.map(q=>({...project(q.site!),q})).sort((u,v)=>u.depth-v.depth);
  const path=route(w,here.id,p.id,"char_player",save.characters.char_player?.name);
  const residents=Object.entries(save.characters).filter(([id,c])=>c.status!=="dead" && c.status!=="departed");
  const occupants=(id:string)=>residents.filter(([,c])=>c.location===id);
  const children=places.filter(q=>q.site?.parent===p.id);
  const hearing=perceive(w,p.id,here.id,"speech");
  const sight=perceive(w,p.id,here.id,"sight");
  const large=perceive(w,p.id,here.id,"landmark");
  const parent=a.parent && w.places[a.parent];
  const now=absMinutes(w.current_time);
  const journeys=Object.entries(w.plans??{}).flatMap(([id,r])=>{
    if(!r.from || !r.destination || r.arrive===undefined || r.due===undefined || r.arrive<=now || r.arrive<=r.due)return [];
    const from=markers.find(m=>m.q.id===r.from),to=markers.find(m=>m.q.id===r.destination);
    if(!from || !to || !save.characters[id])return [];
    const t=Math.max(0,(now-r.due)/(r.arrive-r.due));
    return [{id,x:from.x+(to.x-from.x)*t,y:from.y+(to.y-from.y)*t}];
  });
  const local=(w.observations??[]).filter(r=>r.place===p.id).slice(-6).reverse();
  const describe=(ids:string[])=>ids.map(id=>save.characters[id]?.name).filter(Boolean).join(", ")||"none";
  const options=places.map(q=><option key={q.id} value={q.id}>{q.name}{q.id===here.id?" · you":""}</option>);
  return <section className="space-y-2 text-xs" aria-label="Living map">
    <div className="flex gap-2 items-center">
      <select aria-label="Inspect place" className={field} value={p.id} onChange={e=>go(e.target.value)}>{options}</select>
      <button className={btn} onClick={()=>go(here.id)}>Locate me</button>
    </div>
    <svg viewBox="0 0 400 288" className="w-full rounded-xl" style={{background:"#10292c",maxHeight:400}} aria-label="Rotating relief map">
      <defs>
        <pattern id="survey-grid" width="52" height="32" patternUnits="userSpaceOnUse">
          <path d="M0 16L26 0 52 16 26 32Z" fill="none" stroke="#274446" strokeWidth=".8"/>
        </pattern>
        <linearGradient id="grass" x2="1" y2="1"><stop stopColor="#668979"/><stop offset="1" stopColor="#365d53"/></linearGradient>
      </defs>
      <rect width="400" height="288" fill="url(#survey-grid)"/>
      {markers.map(({q,x,y,h})=><path key={q.id} d={"M"+x+" "+y+"v"+h*.785} stroke="#8fac98" strokeDasharray="3 3"/>)}
      {markers.flatMap(({x,y,q},i)=>markers.slice(i+1).map(other=>graph.get(q.id)?.has(other.q.id) ?
        <line key={q.id+other.q.id} x1={x} y1={y} x2={other.x} y2={other.y} stroke="#c6ad7d" strokeWidth="2" strokeDasharray={q.site?.estimated||other.q.site?.estimated?"4 4":undefined}/> : null))}
      {markers.map(({q,x,y})=>{
        const site=q.site!,active=q===p, people=occupants(q.id);
        return <g key={q.id} transform={"translate("+x+" "+y+")"} onClick={()=>select(q.id)} style={{cursor:"pointer"}}>
          <title>{q.name+" · "+people.map(([,c])=>c.name).join(", ")}</title>
          <path d="M-21 0V6L0 18 21 6V0" fill="#233c39" stroke="#618275"/>
          <path d="M-21 0L0 -12 21 0 0 12Z" fill={site.kind==="water"?"#3b8596":"url(#grass)"} stroke={active?gold:"#9cb59c"} strokeWidth={active?2:1}/>
          {site.kind==="hill" && <path d="M-15 0L-1 -23 14 1 0 8Z M-1 -23L0 8 14 1Z" fill="#94ab8e" stroke="#476e61"/>}
          {site.kind==="road" && <path d="M-11 6L11 -6" stroke="#e2bd85" strokeWidth="5"/>}
          {(site.kind==="building" || site.kind==="room") && <g>
            <path d="M-12 -1V-14L0 -7V6Z" fill="#b9926e"/><path d="M0 6V-7L12 -14V-1Z" fill="#e8c797"/>
            {site.kind==="building" && <path d="M-14 -14L0 -27 14 -14 0 -6Z" fill="#b9664a" stroke="#f9b479"/>}
            <path d="M4 3V-5L8 -7V1Z" fill={site.door==="open"?"#203738":"#775340"}/>
          </g>}
          {people.slice(0,4).map(([id],i)=><g key={id} transform={"translate("+(i*6-9)+" 6)"} fill={id==="char_player"?gold:"#fff"} stroke="#1b3031">
            <path d="M-3 0L-2 -7H2L3 0Z"/><circle cy="-9" r="3"/>
          </g>)}
          {people.length>4 && <text x="13" y="-7" fill="#fff" fontSize="12">{people.length}</text>}
          <circle r="20" fill="transparent"/>
        </g>;
      })}
      {journeys.map(j=><g key={j.id} transform={"translate("+j.x+" "+j.y+")"}>
        <circle r="5" stroke="#113030" fill={gold}/>
        <text y="-10" textAnchor="middle" fontSize="12" stroke="#10292c" strokeWidth="3" paintOrder="stroke" fill={gold}>{save.characters[j.id].name}</text>
      </g>)}
      {markers.filter(m=>m.q===p||m.q===here).reverse().map(({q,x,y})=>
        <text key={q.id} x={Math.max(83,Math.min(317,x))} y={y+32} textAnchor="middle" fontSize="14" stroke="#10292c" strokeWidth="4" paintOrder="stroke" fill={q===p?gold:"#fff"} pointerEvents="none">{q.name.slice(0,24)}</text>)}
      <g transform={"translate(366 36) rotate("+(bearing*45)+")"}><path d="M0 -14L6 8 0 4 -6 8Z" fill={gold}/><text y="-17" textAnchor="middle" fontSize="11" fill="white">N</text></g>
      <path d="M16 266v5h100v-5" stroke="#d0e6da" fill="none"/>
      <text x="16" y="261" fill="#d0e6da" fontSize="12">{Math.round(100/scale)} m</text>
      <text x="380" y="272" textAnchor="end" fill="#d0e6da" fontSize="12">{interior?"Interior":"Overview"} · ×{zoom}</text>
    </svg>
    <div className="flex flex-wrap gap-1">
      <button className={btn} onClick={()=>rotate(bearing-1)} aria-label="Rotate left">↶</button>
      <button className={btn} onClick={()=>rotate(bearing+1)} aria-label="Rotate right">↷</button>
      <button className={btn} disabled={zoom<=1} onClick={()=>setZoom(zoom/2)} aria-label="Zoom out">−</button>
      <button className={btn} disabled={zoom>=64} onClick={()=>setZoom(zoom*2)} aria-label="Zoom in">+</button>
      {children.length>0 && <button className={btn} onClick={()=>{enter(p.id);setZoom(1);}}>Rooms · {children.length}</button>}
      {interior && <button className={btn} onClick={()=>go(interior)}>Outside</button>}
    </div>
    <div className="leading-relaxed">
      <strong>{p.name}</strong> · {a.kind}{parent?" in "+parent.name:""} {a.door && "· "+a.door} {a.owner && "· "+a.owner}
      <div>{a.estimated?"Estimated position":"Elevation "+a.y+" m"} · {p===here?"You are here":<>
        {Math.round(metres(a,here.site))} m away · {path===Infinity?"No accessible route":path===undefined?"Walk unknown":path+" min walk"}</>}</div>
      {p!==here && <div>From here · {sight?"visible":large?"large changes only":"out of sight"} · {hearing?"speech carries":"out of earshot"}</div>}
      <div>Present · {occupants(p.id).map(([,c])=>c.name).join(", ")||"no one"}</div>
      {p.objects?.map((o,i)=><div key={i}>{o.name} {o.state} {o.owner && save.characters[o.owner]?.name}</div>)}
      {children.map(q=><button key={q.id} className={btn} onClick={()=>go(q.id)}>{q.name}</button>)}
    </div>
    {local.length>0 && <details>
      <summary className="cursor-pointer py-2">GM view · Who noticed what</summary>
      {local.map((r,i)=><div className="py-2 space-y-1" key={i}>
        <div className="opacity-70">Turn {r.turn} · {r.sense}</div>
        <div>{r.quote}</div>
        <div>Direct · {describe(r.witnesses)}</div>
        {!!r.distant.length && <div>Distant trace · {describe(r.distant)}</div>}
      </div>)}
    </details>}
    {onSave && <>
      <div className="flex gap-1">
        <select aria-label="Character to place" className={field} value={person} onChange={e=>pick(e.target.value)}>
          <option value="">Move someone here…</option>
          {residents.filter(([,c])=>c.location!==p.id).map(([id,c])=><option key={id} value={id}>{c.name}</option>)}
        </select>
        <button className={btn} disabled={busy || !person} onClick={()=>run(()=>api.setLocation(save.id,person,p.id))}>Place</button>
      </div>
      <details key={p.id}>
        <summary className="cursor-pointer py-2">Edit position, roads and access</summary>
        <form className="grid grid-cols-2 gap-2" onSubmit={e=>{
          e.preventDefault();
          const data=new FormData(e.currentTarget);
          const value=(k:string)=>String(data.get(k)??"");
          const draft={x:Number(value("x")),y:Number(value("y")),z:Number(value("z")),
            kind:value("kind"),door:value("door"),parent:value("parent"),owner:value("owner"),
            light:value("light"),noisy:data.has("noisy"),links:data.getAll("links").map(String)} as Site;
          void run(()=>api.updateSite(save.id,p.id,draft));
        }}>
          {(["x","y","z"] as const).map((k,i)=><label key={k}>{["East","Elevation","South"][i]} (m)
            <input required className={field} type="number" step="any" name={k} defaultValue={a[k]}/></label>)}
          <label>Type<select name="kind" className={field} defaultValue={a.kind}>{terrain.map(t=><option key={t}>{t}</option>)}</select></label>
          <label>Door<select name="door" className={field} defaultValue={a.door??""}><option value="">None</option>{doors.map(t=><option key={t}>{t}</option>)}</select></label>
          <label>Owner<input name="owner" className={field} defaultValue={a.owner}/></label>
          <label>Inside<select name="parent" className={field} defaultValue={a.parent??""}><option value="">Outside</option>{options.filter(q=>q.key!==p.id)}</select></label>
          <label>Light<select className={field} name="light" defaultValue={a.light??""}><option value="">Daylight</option><option>lit</option><option>dark</option></select></label>
          <label><input type="checkbox" name="noisy" defaultChecked={a.noisy}/> Noisy</label>
          <fieldset className="col-span-2"><legend>Roads</legend>
            {places.filter(q=>q!==p).map(q=><label key={q.id} className="block py-1"><input type="checkbox" name="links" value={q.id} defaultChecked={a.links.includes(q.id)||q.site?.links.includes(p.id)}/> {q.name}</label>)}
          </fieldset>
          <button className="btn btn-accent col-span-2" disabled={busy}>Save position</button>
        </form>
      </details>
    </>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
