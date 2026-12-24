import test from "node:test";
import assert from "node:assert/strict";
import {compile,solve} from "../geometry.mjs";
import {spaceExamples} from "../space-examples.mjs";
import {convexPolyhedron,section,plane,signed} from "../space-math.mjs";
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,[a,b].join(" != "));
test("Bát diện đều có 6 đỉnh, 12 cạnh, 8 mặt và thể tích đúng",()=>{
  const s=spaceExamples[23].spec,o=solve(s).by.get("solid");
  assert.equal(o.vertices.length,6);assert.equal(o.edges.length,12);assert.equal(o.faces.length,8);
  near(o.volume,32/3);near(o.area,16*Math.sqrt(3));
  assert.ok(o.faces.every(f=>f.vertices.length===3));
  assert.equal(compile(s).items.filter(i=>i.type==="polygon").length,8);
});
test("Chóp cụt, tiết diện chính giữa và các diện tích mặt bản địa",()=>{
  const s=spaceExamples[24].spec,{by}=solve(s),o=by.get("solid");
  near(o.volume,28);near(by.get("slice").area,9);assert.equal(o.faces.length,6);
  const f=plane([0,0,1.5],[0,0,1],"section");
  assert.ok(section(o,f,"section").vertices.every(p=>Math.abs(signed(p,f))<1e-8));
  assert.equal(compile(s).items.filter(i=>i.type==="polygon").length,7);
});
test("Hull không thay hình khi đổi thứ tự, loại bỏ tọa độ trùng hoặc điểm không phải đỉnh",()=>{
  const v=[[2,0,0],[0,2,0],[-2,0,0],[0,-2,0],[0,0,2],[0,0,-2]];
  const a=convexPolyhedron(v,"test"),b=convexPolyhedron(v.slice().reverse(),"test");
  near(a.volume,b.volume);near(a.area,b.area);
  for(const set of [[...v,v[0]],[...v,[0,0,0]],[...v,[1,1,0]],v.slice(0,4)])
    assert.throws(()=>convexPolyhedron(set,"test"));
});
