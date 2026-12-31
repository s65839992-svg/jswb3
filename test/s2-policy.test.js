import test from 'node:test';
import assert from 'node:assert/strict';
import {nextPolicy,operations} from '../apps/admin/launch.js';
import {capabilities} from '../apps/worker/launch.js';
const row={stage:'S1',members:'[]',trc:0,revision:1,stopped:'[]'};
const base={reason:'isolated readiness',revision:1,approved:true};
const configure=n=>nextPolicy(row,{...base,action:'configure',stage:'S2',trc:false,members:Array.from({length:n},(_,i)=>'U'+(80000+i))});
for (const n of [19,20,50,51]) test('roster '+n,()=>{
 if(n===19||n===51) assert.throws(()=>configure(n),/invalid/);
 else assert.equal(configure(n).members.length,n);
});
test('S1 cannot expose trading via empty stops',()=>{
 const c=capabilities(row);
 for (const k of ['orders','matches','quotes','withdraw','accounts']) assert.equal(c[k],false);
 assert.deepEqual(c.networks,[]);
});
const expected=['register','publish','match','quote','order','BEP20','TRC20','withdraw','payout','credit','settle'];
assert.deepEqual([...operations].sort(),[...expected].sort());
for(const op of expected)test('policy stop and resume '+op,()=>{
 const start={...row,stage:'S2',members:JSON.stringify(configure(20).members)};
 const pause={...base,action:'stop',operations:[op],approved:false};
 const stopped=nextPolicy(start,pause);
 assert.deepEqual(stopped.stopped,[op]);
 assert.equal(JSON.stringify(stopped.members),start.members);
 const current={...start,stopped:JSON.stringify([op])};
 const resume={...base,action:'resume',operations:[op],reconciled:true};
 for(const k of ['approved','reconciled'])assert.throws(()=>nextPolicy(current,{...resume,[k]:false}),/invalid/);
 assert.deepEqual(nextPolicy(current,resume).stopped,[]);
});
