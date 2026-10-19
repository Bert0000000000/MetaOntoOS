import asyncio
import copy
import json
import sys
import unittest
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).parents[1]))
import runner
from tests.test_modeling_generation_quality import fixture

class OrchestrationTests(unittest.TestCase):
    def drive(self, data, responses):
        emitted=[]; requests=[]
        def complete(bridge,system,payload):
            requests.append(copy.deepcopy(payload))
            return copy.deepcopy(responses.pop(0))
        with patch.object(runner.CompletionBridge,'__call__',complete),patch.object(runner,'emit',emitted.append):
            asyncio.run(runner.run({'type':'start','input':data}))
        return emitted[-1],requests

    def test_real_composite_repair_uses_full_data_without_sending_rows(self):
        draft,rows=fixture()
        data={'rows':rows,'headers':{'费用':['单号','明细号','金额']},'context':'','questions':[],'existingTypes':[]}
        concepts=copy.deepcopy(draft); concepts['mappings']=[]
        result,requests=self.drive(data,[concepts,{'mappings':draft['mappings']},{'repairs':[{'kind':'identity','id':'line','identity':['line_no','document_id'],'reason':'单据内明细编号'}]}])
        self.assertEqual(result['draft']['classes'][0]['identity'],['line_no','document_id'])
        self.assertFalse(result['draft']['classes'][0]['accepted'])
        self.assertEqual(result['quality']['repairRounds'],1)
        self.assertEqual(result['quality']['fullDataRows'],2)
        self.assertFalse(any('rows' in r for r in requests))

    def test_all_sheets_global_then_three_sheet_groups(self):
        draft,rows=fixture();concepts=copy.deepcopy(draft);concepts['mappings']=[]
        headers={f's{i}':['id'] for i in range(4)}
        data={'rows':[],'headers':headers,'context':'','questions':[],'existingTypes':[]}
        result,requests=self.drive(data,[concepts,{'mappings':[]},{'mappings':[]}])
        self.assertEqual(len(requests[0]['profile']['sheets']),4)
        self.assertEqual([len(r['profile']['sheets']) for r in requests[1:]],[3,1])
        self.assertEqual(result['quality']['unmappedSheets'],list(headers))

    def test_strict_json_duplicate_nonfinite_and_unknown_source(self):
        for text in ['{"a":1,"a":2}','{"n":NaN}']:
            with self.assertRaises(ValueError): runner.strict_json(text)
        with self.assertRaises(runner.ProtocolError): runner.parse_start({'type':'start','input':{'rows':[{'sheet':'unknown','row':2,'values':{}}],'headers':{'s':['a']},'context':'','questions':[],'existingTypes':[]}})

if __name__=='__main__':unittest.main()

class BoundaryTests(unittest.TestCase):
    def test_4000_character_instructions_are_preserved_at_model_boundary(self):
        draft,rows=fixture(); concepts=copy.deepcopy(draft); concepts['mappings']=[]
        concepts.pop('semantics',None)
        data={'rows':rows,'headers':{'费用':['单号','明细号','金额']},'context':'甲'*4000,'questions':[],'existingTypes':[]}
        result,requests=OrchestrationTests().drive(data,[concepts,{'mappings':draft['mappings']},{'repairs':[]}])
        self.assertTrue(all(r.get('businessContext',data['context'])==data['context'] for r in requests))
        self.assertEqual(result['quality']['businessContext'],data['context'])
        self.assertLessEqual(len(result['draft']['semantics']['context']),2000)

    def test_source_container_and_primitive_validation(self):
        base={'rows':[],'headers':{'s':['a']},'context':'','questions':[],'existingTypes':[]}
        malformed=[None,{},'rows',[{'sheet':'s','row':2,'values':[]}],[{'sheet':'s','row':2,'values':{'a':{'nested':1}}}],[{'sheet':[],'row':2,'values':{}}]]
        for rows in malformed:
            with self.subTest(rows=rows),self.assertRaises(runner.ProtocolError):
                runner.parse_start({'type':'start','input':{**base,'rows':rows}})

    def test_invalid_repair_never_emits_stale_success(self):
        draft,rows=fixture(); concepts=copy.deepcopy(draft);concepts['mappings']=[]
        data={'rows':rows,'headers':{'费用':['单号','明细号','金额']},'context':'','questions':[],'existingTypes':[]}
        with self.assertRaises(ValueError):
            OrchestrationTests().drive(data,[concepts,{'mappings':draft['mappings']},{'repairs':[{'kind':'identity','id':'line','identity':['amount'],'reason':'not allowed','untrusted':True}]}])

class SourceReferenceTests(unittest.TestCase):
    def test_distinct_trim_collisions_and_reserved_names_round_trip(self):
        headers={' Sheet ':[' Code ','Code','__source_ref_0001__']}
        codec=runner.ExactSourceNames(headers)
        rows,escaped=codec.encode([{'sheet':' Sheet ','row':2,'values':{' Code ':'001','Code':'002','__source_ref_0001__':'003'}}])
        sheet=next(iter(escaped));columns=escaped[sheet]
        self.assertEqual(len(set(columns)),3)
        self.assertNotEqual(sheet,'__source_ref_0001__')
        self.assertEqual(rows[0]['values'][columns[0]],'001')
        draft={'classes':[{'evidence':[{'sheet':sheet,'columns':columns}]}],'relationships':[],'mappings':[{'sheet':sheet,'bindings':dict(zip(['a','b','c'],columns))}],'notes':[]}
        quality={'unmappedSheets':[sheet],'identities':[{'examples':[{'rows':[sheet+':2']}]}]}
        draft,quality=codec.restore(draft,quality)
        self.assertEqual(draft['mappings'][0]['sheet'],' Sheet ')
        self.assertEqual(list(draft['mappings'][0]['bindings'].values()),headers[' Sheet '])
        self.assertEqual(quality['identities'][0]['examples'][0]['rows'],[' Sheet :2'])
