// Run from the repository root. Nothing in the map reads or ships save files.
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
const walk = dir => fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
  const file=path.posix.join(dir,e.name);
  return e.isDirectory()?walk(file):/\.(tsx?|js|swift)$/.test(file)?[file]:[];
});
const files=[...walk("src"),...walk("relay/src"),...walk("ios"),"public/sw.js"].sort();
const modules=files.map(file=>{
  const text=fs.readFileSync(file,"utf8");
  const m={file,lines:text.trimEnd().split("\n").length,links:[],symbols:[],writes:[],calls:[]};
  if(file.endsWith(".swift"))return m;
  const tree=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true);
  const line=n=>tree.getLineAndCharacterOfPosition(n.getStart()).line+1;
  function link(spec,kind){
    if(!spec?.startsWith("."))return;
    const p=path.posix.join(path.posix.dirname(file),spec).replace(/\.js$/,"");
    const dest=files.find(f=>[p,p+".ts",p+".tsx",p+".js",p+"/index.ts"].includes(f));
    if(!dest) {if(!p.endsWith(".css")) console.warn("Outside graph",file,spec); return;}
    if(!m.links.some(([d,k])=>d===dest&&kind===k))m.links.push([dest,kind]);
  }
  function visit(n) {
    if(ts.isImportDeclaration(n)||ts.isExportDeclaration(n)){
      const clause=n.importClause, bindings=clause?.namedBindings;
      const types=n.isTypeOnly||clause?.isTypeOnly||(!clause?.name&&bindings?.elements?.length&&bindings.elements.every(x=>x.isTypeOnly));
      link(n.moduleSpecifier?.text,types?"type":"import");
    }
    if(ts.isFunctionDeclaration(n)&&n.name&&n.modifiers?.some(x=>x.kind===ts.SyntaxKind.ExportKeyword))m.symbols.push([n.name.text,line(n)]);
    if(ts.isCallExpression(n)) {
      if(n.expression.kind===ts.SyntaxKind.ImportKeyword)link(n.arguments[0]?.text,"lazy");
      if(ts.isIdentifier(n.expression)&&/^(putSave|commitCurrent|putSideRow|deleteSideRow|writeJournal|clearJournal|runTurn|runInterlude|runMontage|complete|completeStream|applyDiff|syncPresence|pushSnapshot|enforceWorld|resolveTravel|shapeCheck|physicalRecord|repairPlan)$/.test(n.expression.text))
        m.calls.push([n.expression.text,line(n)]);
    }
    const lhs=ts.isBinaryExpression(n)&&n.operatorToken.kind>=ts.SyntaxKind.FirstAssignment&&n.operatorToken.kind<=ts.SyntaxKind.LastAssignment?n.left:
      ts.isDeleteExpression(n)?n.expression:
      (ts.isPostfixUnaryExpression(n)||ts.isPrefixUnaryExpression(n))&&[ts.SyntaxKind.PlusPlusToken,ts.SyntaxKind.MinusMinusToken].includes(n.operator)?n.operand:
      ts.isCallExpression(n)&&ts.isPropertyAccessExpression(n.expression)&&["push","pop","shift","unshift","splice","sort"].includes(n.expression.name.text)?n.expression.expression:null;
    if(lhs){
      const field=lhs.getText().match(/^(?:s|state|save)\.(\w+)(?:\.(\w+))?/);
      if(field)m.writes.push([field[1]==="world"&&field[2]?"world."+field[2]:field[1],line(lhs)]);
    }
    ts.forEachChild(n,visit);
  }
  visit(tree);
  return m;
});
const byFile=new Map(modules.map(m=>[m.file,m]));
// The bridges are platform entry points, not JS imports.
for(const [a,b] of [["src/ios.ts","ios/App.swift"],["ios/App.swift","ios/Engine.swift"],["ios/Engine.swift","ios/engine.js"],["src/relay.ts","relay/src/index.ts"],["relay/src/push.ts","public/sw.js"]])byFile.get(a).links.push([b,"bridge"]);
const reach=(seed,all=false)=>{
  const seen=new Set(seed);
  for(const file of seen) for(const [dep,kind] of byFile.get(file).links)if(all||kind==="import")seen.add(dep);
  return seen;
};
const cycles=[];
for(const file of files){
  if(cycles.some(c=>c.includes(file)))continue;
  const group=[...reach([file])].filter(f=>reach([f]).has(file));
  if(group.length>1)cycles.push(group);
}
const reached=reach(["src/main.tsx","ios/engine.js","relay/src/index.ts","public/sw.js"],true);
const unseen=files.filter(f=>!reached.has(f));
const stats={modules:files.length,engine:files.filter(f=>f.startsWith("src/engine/")).length,links:modules.flatMap(m=>m.links).filter(l=>l[1]!=="bridge").length,cycles,unseen};
console.log(stats);
console.log("Most imports",modules.toSorted((a,b)=>b.links.length-a.links.length).slice(0,5).map(m=>[m.file,m.links.length,m.writes.length]));
const output=process.argv[2]||"engine-map.html";
const data=JSON.stringify({stats,modules}).replaceAll("<","\\u003c");
fs.writeFileSync(output,fs.readFileSync("tools/engine-map.html","utf8").replace("/*GRAPH*/",()=>data));
