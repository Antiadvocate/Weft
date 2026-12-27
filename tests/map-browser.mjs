// Run in CI against a phone-sized Chromium viewport. No network or model access.
import { build } from "esbuild";
import { chromium } from "playwright";
import { readdirSync } from "node:fs";
import assert from "node:assert/strict";

const {outputFiles:[script]}=await build({stdin:{resolveDir:process.cwd(),loader:"jsx",contents:`
  import React from "react";
  import {createRoot} from "react-dom/client";
  import Relief from "./src/views/Relief";
  import {newSave,registerCharacter} from "./src/engine/state";
  import {setSite} from "./src/engine/geography";
  import {syncPresence} from "./src/engine/turn";
  import {putSave} from "./src/store";
  const s=newSave("Island",{name:"Island"});
  for(const [id,name] of [["loc_a","Pier"],["loc_b","Inn"]]) {
    s.world.places[id]={id,name,description_facts:name,contains:[],founding:true};
  }
  s.world.player_location="loc_a";
  registerCharacter(s,{character_id:"char_player",name:"Mira",age:30,location:"loc_a"});
  registerCharacter(s,{character_id:"char_b",name:"Sol",age:32,location:"loc_b"});
  setSite(s.world,"loc_a",{x:0,z:0,links:["Inn"]});
  setSite(s.world,"loc_b",{x:30,z:20,kind:"building"});
  syncPresence(s);
  function MapTest(){
    const [save,update]=React.useState(s);
    return <Relief save={save} onSave={update}/>;
  }
  putSave(s).then(()=>createRoot(document.body).render(<MapTest/>));
`},write:false,bundle:true,format:"iife",platform:"browser"});
const browser=await chromium.launch({channel:"chrome"});
try{
  const page=await browser.newPage({viewport:{width:375,height:812}});
  const errors=[];
  page.on("pageerror",e=>{errors.push(e.message);console.error(e.message)});
  page.setDefaultTimeout(6000);
  await page.route("**/*",route=>route.fulfill({contentType:"text/html",body:"<!doctype html><body></body>"}));
  await page.goto("http://localhost/");
  await page.addStyleTag({path:"dist/assets/"+readdirSync("dist/assets").find(f=>f.endsWith(".css"))});
  await page.addScriptTag({content:script.text});
  await page.getByLabel("Rotate left").click();
  await page.getByLabel("Zoom in").click();
  await page.getByLabel("Inspect place").selectOption("loc_b");
  await page.getByText("Edit position, roads and access").click();
  await page.locator('[name="y"]').fill("7");
  await page.getByText("Save position").click();
  await page.getByText("Elevation 7 m",{exact:false}).waitFor();
  await page.getByLabel("Character to place").selectOption("char_player");
  await page.getByRole("button",{name:"Place",exact:true}).click();
  await page.getByText("You are here",{exact:false}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);
}finally{await browser.close()}
