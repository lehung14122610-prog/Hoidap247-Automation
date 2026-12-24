import test from "node:test";
import assert from "node:assert/strict";
import { compile, solve } from "../geometry.mjs";
import { toCommand } from "../commands.mjs";
import { valueAt } from "../expression.mjs";

const curve = (xexpr = "3*cos(t)", yexpr = "2*sin(t)", interval = [0, 6.283185307]) =>
  ({ version: 1, family: "graph", window: [-5,5,-4,4], objects: [
    { id: "C", type: "parametric", xexpr, yexpr, interval }
  ]});
test("Đường tham số bản địa GeoGebra và tọa độ tại t cho sẵn", () => {
  const s=curve();
  s.objects.push({id:"P",type:"point_at_parameter",args:["C"],t:1});
  s.assertions=[{type:"on_parametric",args:["P","C"],t:1}];
  const p=solve(s).by.get("P").p;
  assert.ok(Math.abs(p[0]-3*Math.cos(1))<1e-12);
  assert.ok(Math.abs(p[1]-2*Math.sin(1))<1e-12);
  const plan=compile(s);
  const item=plan.items.find(i=>i.type==="parametric");
  assert.equal(item.command,toCommand(item));
  assert.match(item.command,/^G\d+=Curve\(/);
  assert.match(item.command,/cos\(t\)/);
  assert.ok(plan.shapes.find(o=>o.type==="parametric").paths[0].length>700);
});
test("Kiểm tra hoa thị cực không phải đa giác xấp xỉ khi xuất", () => {
  const s=curve("3*cos(3*t)*cos(t)","3*cos(3*t)*sin(t)");
  const o=solve(s).by.get("C");
  for(let k=0;k<100;k++){
    const t=k/100*2*Math.PI;
    const [x,y]=o.trees.map(v=>valueAt(v,t));
    assert.ok(Math.abs(x*x+y*y-9*Math.cos(3*t)**2)<1e-10);
  }
  assert.ok(compile(s).items.some(i=>i.type==="parametric"));
});
test("Từ chối điểm không thuộc đường, t ngoài khoảng, đường suy biến và cực", () => {
  for (const s of [curve("2","3"),curve("1/(t-1)","t",[0,2]),curve("t","sqrt(t)",[-1,2]),curve("t","t",[2,1])])
    assert.throws(()=>compile(s));
  const s=curve();s.objects.push({id:"A",type:"point_at_parameter",args:["C"],t:7});
  assert.throws(()=>solve(s),{code:"DOMAIN"});
  s.objects[1]={id:"A",type:"point",xy:[3,0]};
  s.assertions=[{type:"on_parametric",args:["A","C"],t:1}];
  assert.throws(()=>solve(s),{code:"CONTRADICTION"});
});
test("Không chấp nhận biến sai, mã lạ hoặc cây tham số bị can thiệp", () => {
  for(const expr of ["x","sin(t)+RunScript(t)","t);G1=1","sqrt(y)","t^1000"])
    assert.throws(()=>compile(curve(expr)));
  const item=compile(curve()).items.find(o=>o.type==="parametric");
  for(const bad of [
    {...item,trees:[["evil"],["x"]]},
    {...item,trees:[["num",Infinity],["x"]]},
    {...item,interval:[0,"1)"]},
    {...item,color:99},
    {...item,id:"G1)"},
    {...item,space:true},
  ]) assert.throws(()=>toCommand(bad));
});
