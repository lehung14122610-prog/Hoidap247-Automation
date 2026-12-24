import test from "node:test";
import assert from "node:assert/strict";
import {compile,solve} from "../geometry.mjs";
import {graphs} from "../graph-examples.mjs";
import {piecewiseValue} from "../graph.mjs";
import {toCommand} from "../commands.mjs";
const copy=n=>structuredClone(graphs[n-1].spec);
test("Hàm từng đoạn giữ biên đóng, biên mở, khoảng trống và điểm đúng nhánh",()=>{
  const s=copy(23),o=solve(s).by.get("f");
  assert.equal(piecewiseValue(o.pieces,-3),-2);
  assert.equal(piecewiseValue(o.pieces,0),2);
  assert.equal(piecewiseValue(o.pieces,2),6);
  assert.ok(Number.isNaN(piecewiseValue(o.pieces,3)));
  const plan=compile(s);
  assert.match(plan.items.find(i=>i.type==="piecewise").command,/^f\d+\(x\)=If\(/);
  const open=plan.items.filter(i=>i.endpoint&&i.open);
  assert.deepEqual(open.map(i=>i.expected),[[0,1]]);
  const g=solve(copy(24)).by.get("f");
  assert.ok(Number.isNaN(piecewiseValue(g.pieces,-3))&&Number.isNaN(piecewiseValue(g.pieces,0))&&Number.isNaN(piecewiseValue(g.pieces,4)));
  assert.equal(piecewiseValue(g.pieces,-1),-2);
  assert.equal(piecewiseValue(g.pieces,1),2);
});
test("Không cho hai nhánh chồng miền hoặc chồng điểm biên đóng",()=>{
  const s=copy(23);
  s.objects[0].pieces[0].rightClosed=true;
  assert.throws(()=>solve(s),{code:"DOMAIN"});
  s.objects[0].pieces[1].interval=[-1,2];
  assert.throws(()=>solve(s),{code:"DOMAIN"});
});
test("Hàm từng đoạn báo lỗi khi điểm nằm ở khoảng trống; không suy luận nghiệm tùy ý",()=>{
  const s=copy(24);
  s.objects.push({id:"O",type:"point_at",args:["f"],x:0});
  assert.throws(()=>solve(s),{code:"DOMAIN"});
  s.objects[1]={id:"O",type:"zero",args:["f"],interval:[-2,2]};
  assert.throws(()=>solve(s),{code:"REF_TYPE"});
});
test("AST từng đoạn và kiểu điểm biên được kiểm tra lần nữa ở applet",()=>{
  const plan=compile(copy(23));
  const f=plan.items.find(i=>i.type==="piecewise");
  for(const bad of [
    {...f,pieces:[...f.pieces,{...f.pieces[0]}]},
    {...f,pieces:[{...f.pieces[0],tree:["evil"]},f.pieces[1]]},
    {...f,pieces:[{...f.pieces[0],leftClosed:"yes"},f.pieces[1]]},
  ])assert.throws(()=>toCommand(bad));
  const p=plan.items.find(i=>i.endpoint);
  assert.throws(()=>toCommand({...p,open:"true"}),{code:"COMMAND"});
});
