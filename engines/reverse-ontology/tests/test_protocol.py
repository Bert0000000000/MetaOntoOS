import subprocess, sys, unittest, json
from pathlib import Path

class ProtocolTests(unittest.TestCase):
    def test_bad_json_is_protocol_error(self):
        result = subprocess.run([sys.executable, str(Path(__file__).parents[1] / 'runner.py')], input='{bad}\n', text=True, capture_output=True)
        self.assertIn('"type": "error"', result.stdout)
        self.assertEqual(result.returncode, 1)

if __name__ == '__main__': unittest.main()

class HostErrorTests(unittest.TestCase):
    def test_host_error_remains_typed_and_has_no_success_result(self):
        start={'type':'start','input':{'rows':[],'headers':{'s':['id']},'context':'','questions':[],'existingTypes':[]}}
        failed={'type':'completion-error','id':'completion-1','error':'model failed'}
        result=subprocess.run([sys.executable,str(Path(__file__).parents[1]/'runner.py')],input=json.dumps(start)+'\n'+json.dumps(failed)+'\n',text=True,capture_output=True)
        messages=[json.loads(line) for line in result.stdout.splitlines()]
        self.assertEqual(messages[-1]['code'],'completion_error')
        self.assertFalse(any(m['type']=='result' for m in messages))
        self.assertEqual(result.returncode,1)

class ExactSourceNameTests(unittest.TestCase):
    def test_spaced_source_column_survives_entire_process(self):
        start={'type':'start','input':{'rows':[{'sheet':'Suppliers','row':2,'values':{' Supplier Code ':'001'}}],'headers':{'Suppliers':[' Supplier Code ']},'context':'','questions':[],'existingTypes':[]}}
        child=subprocess.Popen([sys.executable,str(Path(__file__).parents[1]/'runner.py')],stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True,encoding='utf8')
        child.stdin.write(json.dumps(start)+'\n');child.stdin.flush()
        request=json.loads(child.stdout.readline());column=request['payload']['profile']['sheets'][0]['columns'][0]
        source_field=column['name']
        self.assertEqual(column.get('originalName',source_field),' Supplier Code ')
        concepts={'name':'suppliers','classes':[{'id':'supplier','name':'Supplier','properties':[{'id':'code','name':'Code','dataType':'text'}],'identity':['code'],'labelProperty':'code','evidence':[{'kind':'source','detail':'source identifier','sheet':'Suppliers','columns':[source_field]}]}],'mappings':[],'relationships':[]}
        child.stdin.write(json.dumps({'type':'completion-result','id':request['id'],'result':concepts})+'\n');child.stdin.flush()
        request=json.loads(child.stdout.readline())
        child.stdin.write(json.dumps({'type':'completion-result','id':request['id'],'result':{'mappings':[{'id':'m','sheet':'Suppliers','classId':'supplier','bindings':{'code':source_field}}]}})+'\n');child.stdin.flush()
        result=json.loads(child.stdout.readline());child.stdin.close();child.wait(timeout=10)
        self.assertEqual(result['type'],'result',result)
        self.assertEqual(result['draft']['mappings'][0]['bindings']['code'],' Supplier Code ')
        self.assertEqual(result['draft']['classes'][0]['evidence'][0]['columns'],[' Supplier Code '])
        self.assertEqual(result['quality']['identities'][0]['emptyIdentityRows'],0)
        self.assertEqual(child.returncode,0,child.stderr.read())
