import sys,copy,unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).parents[1]))
import runner

class StageRecoveryTests(unittest.TestCase):
 def bridge(self,responses,stage='mapping'):
  emitted=[]; replies=iter(responses)
  def read(_):return {'type':'completion-result','id':emitted[-1]['id'],'result':next(replies)}
  bridge=runner.CompletionBridge()
  payload={'batchIndex':1} if stage=='mapping' else {}
  with patch.object(runner,'emit',emitted.append),patch.object(runner,'read_message',read):
   result=bridge('schema',payload)
  return bridge,result,emitted
 def test_unexpected_mapping_fields_request_bounded_correction(self):
  _,result,events=self.bridge([{'mappings':[],'questions':['question']},{'mappings':[],'notes':['question']}])
  self.assertEqual(result['notes'],['question'])
  self.assertEqual(len(events),2)
  self.assertIn('contractRepair',events[1]['payload'])
  self.assertNotEqual(events[0]['id'],events[1]['id'])
 def test_bad_concepts_are_corrected_without_disabling_extra_field_validation(self):
  good={'name':'test','classes':[{'id':'part','name':'Part','identity':['code'],'labelProperty':'code','properties':[{'id':'code','name':'Code','dataType':'text'}]}],'relationships':[],'mappings':[]}
  bad=copy.deepcopy(good);bad['classes'][0]['__comment']='unsupported'
  _,result,events=self.bridge([bad,good],'concepts')
  self.assertNotIn('__comment',result['classes'][0]);self.assertEqual(len(events),2)
 def test_many_batches_preserve_notes_beyond_draft_thirty(self):
  bridge=runner.CompletionBridge();emitted=[]
  with patch.object(runner,'emit',emitted.append),patch.object(runner,'read_message',lambda _: {'type':'completion-result','id':emitted[-1]['id'],'result':{'mappings':[],'notes':['note']*20}}):
   bridge('schema',{'batchIndex':1});bridge('schema',{'batchIndex':2})
  self.assertEqual(len(bridge.review_notes),40)
 def test_invalid_corrections_stop_after_three_attempts(self):
  with self.assertRaises(runner.ProtocolError) as failure:self.bridge([{'mappings':[],'unexpected':1}]*3)
  self.assertEqual(failure.exception.code,'model_contract')

 def test_platform_budget_is_checked_before_mapping(self):
  good={'name':'test','classes':[{'id':'part','name':'Part','identity':['code'],'labelProperty':'code','properties':[{'id':'code','name':'Code','dataType':'text'}]}],'relationships':[],'mappings':[]}
  bad=copy.deepcopy(good)
  bad['relationships']=[{'id':f'r{i}','name':f'relation{i}','source':'part','target':'part','cardinality':'N:N'} for i in range(50)]
  with self.assertRaisesRegex(ValueError,'platform candidate budget'):runner.CompletionBridge().validate('concepts',bad)
