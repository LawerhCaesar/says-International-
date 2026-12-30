import test from 'node:test';
import assert from 'node:assert/strict';
import { classTeacherCatalog, validClassTeacherSelection } from '../src/lib/classTeacherCatalog.js';

test('only active classes and their active linked sections are selectable', () => {
  const list = classTeacherCatalog([
    {id:'1',name:'Basic 1'}, {id:'2',name:'Basic 2',is_active:false},
    {name:'Basic 3',status:'Archived'}, {name:'Basic 4',deleted_at:'2026'}, 'KG 2', 'Creche'
  ],[
    {className:'Basic 1',name:'Basic 1A'}, {class_id:'1',name:'Basic 1B',active:false},
    {class_id:'2',name:'Basic 2A'}, {class_name:'Basic 1',name:'Basic 1C',status:'Inactive'},
    {class_id:'1',name:'Basic 1D'}, {class_id:'2',class_name:'Basic 1',name:'Basic 1E'},
    {class_level:'Kindergarten 2',name:'Kindergarten 2B'}, 'Basic 10A',
  ]);
  assert.deepEqual(list.map(r=>[r.name,r.sections]),[
    ['Basic 1',['Basic 1A','Basic 1D']], ['KG 2',['Kindergarten 2B']], ['Creche',[]]
  ]);
  assert.ok(validClassTeacherSelection(list,'Creche',''));
  assert.ok(validClassTeacherSelection(list,'Basic 1','Basic 1A'));
  assert.ok(!validClassTeacherSelection(list,'Basic 1',''));
  assert.ok(!validClassTeacherSelection(list,'Basic 1','Kindergarten 2B'));
  assert.ok(!validClassTeacherSelection(list,'Basic 2','Basic 2A'));
});
