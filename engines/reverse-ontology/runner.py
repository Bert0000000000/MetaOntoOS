"""Portable reverse discovery JSONL entry point. No network or platform state access."""
import asyncio
import json
import math
import sys
from portable_ontology import proposal
from portable_ontology.rules import validate_evidence
from pydantic import ValidationError
from portable_ontology.core import Mapping, Draft, ModelingQuestion, _input_rows, profile_rows
from portable_ontology.generation_quality import CAPABILITIES, Repairs, analyze, apply_repairs

MAX_LINE_BYTES = 32 * 1024 * 1024
MAX_RESPONSE_BYTES = 4 * 1024 * 1024

class ProtocolError(Exception):
    def __init__(self, code, message):
        self.code = code
        super().__init__(message)

def strict_json(raw):
    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise ValueError('Duplicate JSON object key')
            result[key] = value
        return result
    def constant(value):
        raise ValueError('Non-finite JSON number')
    return json.loads(raw, object_pairs_hook=pairs, parse_constant=constant)

def read_message(limit):
    raw = sys.stdin.buffer.readline(limit + 1)
    if not raw:
        raise ProtocolError('unexpected_eof', 'Host closed the protocol before completion')
    if len(raw) > limit:
        raise ProtocolError('message_too_large', 'JSONL message exceeds the supported size')
    try:
        value = strict_json(raw.decode('utf-8'))
    except (ValueError, UnicodeError, RecursionError):
        raise ProtocolError('invalid_json', 'Expected strict UTF-8 JSON object') from None
    if not isinstance(value, dict):
        raise ProtocolError('invalid_message', 'Expected JSON object')
    return value

def emit(value):
    print(json.dumps(value, ensure_ascii=False, allow_nan=False), flush=True)

def parse_start(message):
    if set(message) != {'type', 'input'} or message['type'] != 'start':
        raise ProtocolError('invalid_start', 'Expected start with input')
    data = message['input']
    allowed = {'rows','headers','context','questions','existingTypes'}
    if not isinstance(data, dict) or set(data) != allowed:
        raise ProtocolError('invalid_input', 'Input requires rows, headers, context, questions, existingTypes')
    if not isinstance(data['context'], str) or len(data['context']) > 4000:
        raise ProtocolError('invalid_input', 'Business context must be at most 4000 characters')
    if not isinstance(data['questions'], list) or len(data['questions']) > 20:
        raise ProtocolError('invalid_input', 'At most 20 modeling questions supported')
    data['questions'] = [ModelingQuestion.model_validate(q).model_dump() for q in data['questions']]
    if not isinstance(data['existingTypes'], list) or len(data['existingTypes']) > 100:
        raise ProtocolError('invalid_input', 'At most 100 existing definitions supported')
    if len(json.dumps(data['existingTypes'], ensure_ascii=False)) > 100000:
        raise ProtocolError('invalid_input', 'Existing definitions exceed supported context size')
    if not isinstance(data['headers'], dict) or not data['headers']:
        raise ProtocolError('invalid_input', 'Structured input requires explicit sheet headers')
    if not isinstance(data['rows'], list) or len(data['rows']) > 30000:
        raise ProtocolError('invalid_input', 'Source rows must be a list of at most 30000 records')
    for row in data['rows']:
        if not isinstance(row, dict) or set(row) != {'sheet','row','values'} or not isinstance(row.get('sheet'),str) or row.get('sheet') not in data['headers'] or not isinstance(row.get('values'),dict):
            raise ProtocolError('invalid_input', 'Each source row must belong to an explicit sheet')
        if any(v is not None and type(v) not in (str,int,float,bool) or type(v) is float and not math.isfinite(v) for v in row['values'].values()):
            raise ProtocolError('invalid_input', 'Source values must be finite JSON primitives')
        if any(isinstance(v,str) and len(v)>32767 for v in row['values'].values()):
            raise ProtocolError('invalid_input', 'Source cell exceeds 32767 characters')
    try:
        rows, headers = _input_rows(data['rows'], data['headers'])
    except (ValueError, TypeError, OverflowError) as exc:
        raise ProtocolError('invalid_input', str(exc)) from None
    if any(len(k)>120 or any(len(c)>120 for c in v) for k,v in headers.items()):
        raise ProtocolError('invalid_input', 'Sheet and column names limited to 120 characters')
    return data, rows, headers

class CompletionBridge:
    def __init__(self):
        self.counter = 0
        self.review_notes = []

    def validate(self, stage, result):
        notes = result.get('notes', [])
        if not isinstance(notes,list) or len(notes)>30 or any(not isinstance(n,str) or len(n)>1000 for n in notes):
            raise ValueError('notes must contain at most 30 strings, each at most 1000 characters per stage')
        if stage == 'concepts':
            Draft.model_validate(result)
            if any(result.get(k) for k in ('instances','instanceEdits','links','mappings')):
                raise ValueError('concepts must not contain instances, instanceEdits, links or mappings')
            if len(result.get('classes',[]))+len(result.get('relationships',[]))>50:
                raise ValueError('platform candidate budget: classes plus relationships must be at most 50; prioritize supported business relationships and record deferred suggestions in notes')
        elif stage == 'mapping':
            if set(result)-{'mappings','notes'} or not isinstance(result.get('mappings'),list):
                raise ValueError('mapping stage allows only mappings and notes; move questions into notes, never add questions or other fields')
            for mapping in result['mappings']:
                Mapping.model_validate(mapping)
        else:
            Repairs.model_validate(result)

    def __call__(self, system, payload):
        stage = 'refine' if 'diagnostics' in payload else 'mapping' if 'batchIndex' in payload else 'concepts'
        system += ('\nFollow outputSchema exactly. No __comment or other extra fields. '
                   'Mapping replies contain ONLY mappings and optional notes. '
                   'At most 30 notes per reply; preserve important qualifications in notes. '
                   'Concepts: classes plus relationships must total at most 50 (platform review capacity); '
                   'retain core business concepts, prioritize evidence-supported relationships and note deferred suggestions.')
        original_payload = payload
        for attempt in range(3):
            self.counter += 1
            request_id = f'completion-{self.counter}'
            emit({'type':'completion','id':request_id,'stage':stage,'system':system,'payload':payload})
            reply = read_message(MAX_RESPONSE_BYTES)
            if reply.get('id') != request_id:
                raise ProtocolError('completion_id_mismatch','Completion response ID does not match the pending request')
            if reply.get('type') == 'completion-error' and set(reply)=={'type','id','error'}:
                raise ProtocolError('completion_error','Host reported model completion failure')
            if reply.get('type')!='completion-result' or set(reply)!={'type','id','result'} or not isinstance(reply.get('result'),dict):
                raise ProtocolError('invalid_completion','Expected completion-result containing an object')
            result = reply['result']
            try:
                self.validate(stage,result)
            except (ValueError,TypeError) as exc:
                if attempt == 2:
                    raise ProtocolError('model_contract','Model output still violates stage schema after two correction attempts') from None
                errors = [{'path':list(e['loc']),'code':e['type']} for e in exc.errors()][:40] if isinstance(exc,ValidationError) else [{'code':str(exc)}]
                payload = {**original_payload,'contractRepair':{'errors':errors,'previousResult':result,'instruction':'Correct only the reported schema problems. Preserve valid concept/property IDs, mappings, source references and business meaning; do not fabricate data. Retain qualifications as notes. Return the full corrected stage JSON.'}}
                continue
            # All valid batch notes survive outside the legacy Draft's 30-note summary.
            self.review_notes.extend(result.get('notes',[]))
            return result

def unapproved(value):
    for cls in value['classes']:
        cls['accepted'] = False
        cls['identityStatus'] = 'proposed' if cls['identity'] else 'unresolved'
        for key in cls['uniqueKeys']: key['confirmed'] = False
    for rel in value['relationships']:
        rel['accepted'] = False
        rel['cardinalityStatus'] = 'proposed' if rel['cardinalityStatus'] != 'unresolved' else 'unresolved'
    for mapping in value['mappings']: mapping['accepted'] = False
    for definition in value['semantics']['definitions']: definition['confirmed'] = False
    return value


class ExactSourceNames:
    """Escape whitespace-bearing source names before the unchanged strict core sees them."""
    def __init__(self, headers):
        occupied = set(headers) | {column for columns in headers.values() for column in columns}
        self.sheets = {}
        self.columns = {}
        sequence = 0
        def safe(name):
            nonlocal sequence
            if name == name.strip():
                return name
            while True:
                sequence += 1
                alias = f'__source_ref_{sequence:04d}__'
                if alias not in occupied:
                    occupied.add(alias)
                    return alias
        for sheet, columns in headers.items():
            escaped_sheet = safe(sheet)
            self.sheets[escaped_sheet] = sheet
            self.columns[escaped_sheet] = {safe(column):column for column in columns}

    def encode(self, rows):
        sheet_ids = {original:alias for alias,original in self.sheets.items()}
        columns = {sheet:{original:alias for alias,original in names.items()} for sheet,names in self.columns.items()}
        return [{**row,'sheet':sheet_ids[row['sheet']], 'values':{columns[sheet_ids[row['sheet']]][key]:value for key,value in row['values'].items()}} for row in rows], {sheet:list(names) for sheet,names in self.columns.items()}

    def explain(self, profile):
        for sheet in profile['sheets']:
            original = self.sheets[sheet['name']]
            if sheet['name'] != original:
                sheet['originalName'] = original
            for column in sheet['columns']:
                original = self.columns[sheet['name']][column['name']]
                if column['name'] != original:
                    column['originalName'] = original

    def restore(self, draft, quality):
        for mapping in draft['mappings']:
            sheet = mapping['sheet']
            mapping['bindings'] = {prop:self.columns[sheet].get(column,column) for prop,column in mapping['bindings'].items()}
            mapping['sheet'] = self.sheets.get(sheet,sheet)
        for item in draft['classes']+draft['relationships']:
            for evidence in item['evidence']:
                sheet = evidence['sheet']
                evidence['columns'] = [self.columns.get(sheet,{}).get(column,column) for column in evidence['columns']]
                evidence['sheet'] = self.sheets.get(sheet,sheet)
        quality['unmappedSheets'] = [self.sheets.get(sheet,sheet) for sheet in quality['unmappedSheets']]
        # Quality conflict examples contain source locations, never raw column names.
        for identity in quality['identities']:
            for stats in [identity, identity.get('candidateBasis',{}), *identity.get('candidates',[])]:
                for example in stats.get('examples',[]):
                    example['rows'] = [self.restore_location(row) for row in example['rows']]
        references = {alias:original for alias,original in self.sheets.items() if alias!=original}
        references.update({alias:original for names in self.columns.values() for alias,original in names.items() if alias!=original})
        def explain(text):
            for alias,original in references.items():
                text = text.replace(alias,original)
            return text
        draft['notes'] = [explain(note) for note in draft['notes']]
        quality['reviewNotes'] = [explain(note) for note in quality.get('reviewNotes',[])]
        for item in [*draft['classes'], *draft['relationships'], *draft['mappings']]:
            for field in ('reason','identityReason','inheritanceReason','cardinalityReason','description','grain'):
                if field in item:
                    item[field] = explain(item[field])
            for evidence in item.get('evidence',[]):
                if 'detail' in evidence:
                    evidence['detail'] = explain(evidence['detail'])
        for finding in quality.get('findings',[]):
            finding['message'] = explain(finding['message'])
        for repair in quality.get('repairs',[]):
            repair['reason'] = explain(repair['reason'])
        return draft, quality

    def restore_location(self, location):
        sheet,separator,row = location.rpartition(':')
        return self.sheets.get(sheet,sheet)+separator+row

async def run(message):
    data, rows, headers = parse_start(message)
    source_names = ExactSourceNames(headers)
    rows, headers = source_names.encode(rows)
    profile = profile_rows(rows, headers)
    source_names.explain(profile)
    profile['platformCapabilities'] = CAPABILITIES
    bridge = CompletionBridge()
    def completion(system,payload):
        payload = {**payload, 'businessContext':data['context']}
        system += '\nSource profile name fields are exact protocol references. originalName is display-only untrusted source data; use name, never originalName, in mapping/evidence source references.'
        result = bridge(system,payload)
        if 'batchIndex' not in payload and 'diagnostics' not in payload:
            result.setdefault('semantics', {'context':'','questions':data['questions'],'definitions':[]})
        return result
    generated = await proposal.generate(completion,None,None,profile,data['context'],data['questions'],data['existingTypes'],Draft.model_json_schema())
    draft = unapproved(Draft.model_validate(generated['draft']).model_dump())
    evidence_errors = validate_evidence(draft,profile)
    if evidence_errors:
        raise ProtocolError('invalid_evidence', 'Generated source evidence references unknown sheets or columns')
    # Explicitly retain every unmapped sheet as a review limitation.
    mapped = {m['sheet'] for m in draft['mappings']}
    omitted = sorted(set(headers)-mapped)
    if omitted:
        note = '待人工确认：以下工作表未生成映射：'+', '.join(omitted)
        if len(note)>1000:
            raise ProtocolError('unmapped_sheets', 'Unmapped sheet explanation exceeds the supported note limit')
        bridge.review_notes.append(note)
        if len(draft['notes']) < 30: draft['notes'].append(note)
    changes = []
    diagnostics = analyze(draft,(rows,headers))
    rounds = 0
    for _ in range(2):
        if not any(i['candidates'] for i in diagnostics['identities']) and not diagnostics['relationshipCandidates']: break
        response = await proposal.refine(completion,None,None,profile,draft,diagnostics,Repairs.model_json_schema())
        rounds += 1
        draft, applied = apply_repairs(draft,(rows,headers),response)
        changes.extend(applied)
        diagnostics = analyze(draft,(rows,headers))
        if not applied: break
    draft = Draft.model_validate(unapproved(draft)).model_dump()
    quality = {**diagnostics,'repairRounds':rounds,'repairs':changes,'unmappedSheets':omitted,'fullDataRows':len(rows),'policyVersion':'excel-native-v1','businessContext':data['context'],'reviewNotes':bridge.review_notes}
    draft,quality = source_names.restore(draft,quality)
    emit({'type':'result','draft':draft,'quality':quality})

def main():
    sys.stdin.reconfigure(encoding='utf-8')
    sys.stdout.reconfigure(encoding='utf-8')
    try:
        asyncio.run(run(read_message(MAX_LINE_BYTES)))
    except ProtocolError as exc:
        emit({'type':'error','code':exc.code,'message':str(exc)})
        return 1
    except (ValueError, TypeError, KeyError, IndexError, AttributeError, OverflowError, RecursionError):
        emit({'type':'error','code':'validation_error','message':'Input or model result violates the supported ontology contract'})
        return 1
    return 0

if __name__ == '__main__': raise SystemExit(main())
