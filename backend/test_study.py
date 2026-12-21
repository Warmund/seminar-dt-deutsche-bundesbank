"""End-to-end test of the user study (Nutzerstudie) API against a real PostgreSQL schema."""
import csv
import io
import os
import uuid
from pathlib import Path
from types import SimpleNamespace

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

import main
from auth import admin_user, current_user

ORIGIN = {'Origin': 'http://localhost:5173'}
ITEMS = [  # position, reference, ai, confidence
    (0, 'G', 'G', 0.55), (1, 'C', 'G', 0.62), (2, 'I', 'I', 0.31), (3, 'F', 'M', 0.74), (4, 'K', 'K', 0.95), (5, 'A', 'A', 0.5),
]


@pytest.fixture()
def study(monkeypatch):
    url = os.environ.get('TEST_DATABASE_URL')
    if not url:
        pytest.skip('TEST_DATABASE_URL fehlt')
    url = url.replace('-pooler.', '.')
    schema = 'study_test_' + uuid.uuid4().hex
    with psycopg.connect(url, autocommit=True) as c:
        c.execute(f'CREATE SCHEMA {schema}')
    run_id = uuid.uuid4()
    with psycopg.connect(url, options=f'-c search_path={schema}', row_factory=dict_row) as c:
        c.execute(Path(__file__).with_name('schema.sql').read_text())
        admin = c.execute("INSERT INTO app_users(username,password_hash,is_admin) VALUES('admin','unused',true) RETURNING id, username, is_admin").fetchone()
        c.execute("INSERT INTO classification_runs(id,user_id,name,model,prompt,sources) VALUES(%s,%s,'Studienlauf','gpt-5-mini','p','{}')", (run_id, admin['id']))
        for position, reference, ai, conf in ITEMS:
            c.execute("INSERT INTO classification_run_items(run_id,position,osm_type,osm_id,name,reference,snapshot,state,result) "
                      "VALUES(%s,%s,'way',%s,%s,%s,%s,'done',%s)",
                      (run_id, position, position + 100, f'Firma {position}', reference,
                       Jsonb({'texts': {'website': f'Text {position}'}, 'images': {'osm': {'object_key': 'k'}}}),
                       Jsonb({'prediction': {'category': ai, 'explanation': 'Begründung'}, 'confidence': conf})))
        c.execute("INSERT INTO classification_run_items(run_id,position,osm_type,osm_id,name,reference,snapshot,state) VALUES(%s,9,'way',9,'Offen','B','{}','pending')", (run_id,))

    def database():
        with psycopg.connect(url, options=f'-c search_path={schema}', row_factory=dict_row) as connection:
            yield connection

    prompts = []

    def fake_model(connection, user, model, prompt, content, clue=False):
        import study_text
        if prompt == study_text.PROMPT:
            return None, '{"website":[{"kind":"heading","end":1}]}'
        prompts.append(prompt)
        return SimpleNamespace(model='test-model'), 'Antwort aus den Quellen.'

    import classification_api
    monkeypatch.setattr(classification_api, 'model_call', fake_model)
    main.app.dependency_overrides[main.database] = database
    main.app.dependency_overrides[admin_user] = lambda: admin
    main.app.dependency_overrides[current_user] = lambda: admin
    try:
        yield SimpleNamespace(url=url, schema=schema, run_id=run_id, admin=admin, prompts=prompts,
                              db=lambda: psycopg.connect(url, options=f'-c search_path={schema}', row_factory=dict_row))
    finally:
        main.app.dependency_overrides.clear()
        with psycopg.connect(url, autocommit=True) as c:
            c.execute(f'DROP SCHEMA {schema} CASCADE')


def test_full_study_flow(study, monkeypatch):
    admin = TestClient(main.app, headers=ORIGIN)
    person = TestClient(main.app, headers=ORIGIN)

    # Case sets can be chosen freely from finished cases of a run.
    assert admin.get('/api/study/admin/runs').json()['items'][0]['done'] == 6
    candidates = admin.get(f'/api/study/admin/runs/{study.run_id}/candidates').json()['items']
    assert len(candidates) == 6 and candidates[1]['correct'] is False
    body = {'name': 'Studie', 'run_id': str(study.run_id), 'positions': [0, 1, 2], 'threshold': 0.8}
    assert admin.post('/api/study/admin/case-sets', json={**body, 'positions': [0, 0]}).status_code == 422
    assert admin.post('/api/study/admin/case-sets', json={**body, 'positions': [0, 9]}).status_code == 422
    case_set = admin.post('/api/study/admin/case-sets', json=body).json()
    with study.db() as c:
        assert c.execute('SELECT count(*) AS n FROM study_prepared_texts').fetchone()['n'] == 3
    path = f'/api/study/admin/runs/{study.run_id}/cases/3/prepare'
    with monkeypatch.context() as patch:
        patch.delitem(main.app.dependency_overrides, admin_user)
        patch.delitem(main.app.dependency_overrides, current_user)
        assert person.post(path).status_code == 401
    assert admin.post(path).status_code == 200
    assert admin.post(path).status_code == 200
    updated = admin.put(f"/api/study/admin/case-sets/{case_set['id']}", json={**body, 'name': 'Hauptstudie', 'positions': [0, 1, 2, 3]})
    assert updated.status_code == 200 and updated.json()['positions'] == [0, 1, 2, 3]

    # Test runs freeze the case selection.
    created = admin.post('/api/study/admin/sessions', json={'case_set_id': case_set['id'], 'participant_code': 'P01', 'language': 'en', 'name': ' Testlauf '})
    assert created.status_code == 201
    session_id, code = created.json()['id'], created.json()['access_code']
    assert len(code) == 9 and code[4] == '-'
    assert admin.post('/api/study/admin/sessions', json={'case_set_id': case_set['id'], 'participant_code': 'p01'}).status_code == 409
    assert admin.put(f"/api/study/admin/case-sets/{case_set['id']}", json=body).status_code == 409
    details_path = f"/api/study/admin/case-sets/{case_set['id']}/details"
    details = {'name': ' Hauptstudie aktualisiert ', 'note': ' Auswahl für die Hauptstudie '}
    assert admin.put(details_path, json={**details, 'positions': [0]}).status_code == 422
    renamed = admin.put(details_path, json=details)
    assert renamed.status_code == 200
    prior = updated.json()
    assert {**renamed.json(), 'updated_at': prior['updated_at']} == {
        **prior, 'name': details['name'].strip(), 'note': details['note'].strip(),
    }
    # Difficulty labels (second factor of the 2x2 design) stay editable after real test runs.
    labels = {'0': 'easy', '1': 'easy', '2': 'hard', '3': 'hard'}
    assert admin.put(f"/api/study/admin/case-sets/{case_set['id']}/difficulty", json={'difficulty': {'5': 'easy'}}).status_code == 422
    assert admin.put(f"/api/study/admin/case-sets/{case_set['id']}/difficulty", json={'difficulty': {'0': 'medium'}}).status_code == 422
    assert admin.put(f"/api/study/admin/case-sets/{case_set['id']}/difficulty", json={'difficulty': labels}).json()['difficulty'] == labels
    copy = admin.post(f"/api/study/admin/case-sets/{case_set['id']}/copy")
    assert copy.status_code == 201 and copy.json()['positions'] == [0, 1, 2, 3]
    locked_set = admin.get('/api/study/admin/case-sets').json()['items'][1]
    assert locked_set['locked'] is True and locked_set['name'] == 'Hauptstudie aktualisiert'

    # Participants only need the access code; codes are case-insensitive and the dash is optional.
    assert person.get('/api/study/me').status_code == 401
    assert person.post('/api/study/access', json={'code': 'AAAA-AAAA'}).status_code == 401
    assert person.post('/api/study/access', json={'code': code}, headers={'Origin': 'https://evil.example'}).status_code == 403
    access = person.post('/api/study/access', json={'code': code.replace('-', '').lower()})
    assert access.status_code == 200 and access.json() == {'status': 'created', 'language': 'en'}
    me = person.get('/api/study/me').json()
    assert me['status'] == 'created' and me['cases'] == [] and me['total'] == 4
    assert person.get('/api/study/me/cases/1').status_code == 409
    assert person.post('/api/study/me/start').status_code == 422
    assert person.post('/api/study/me/start', json={'consent': False}).status_code == 422
    assert person.get('/api/study/me').json()['status'] == 'created'
    assert person.post('/api/study/me/start', json={'consent': True}).status_code == 200
    assert person.post('/api/study/me/start', json={'consent': True}).status_code == 200
    me = person.get('/api/study/me').json()
    assert me['status'] == 'running' and [c['rank'] for c in me['cases']] == [1, 2, 3, 4]

    monkeypatch.setattr('study_text.prepare', lambda *args: pytest.fail('Unexpected live preparation'))
    # No reference information reaches the participant.
    for rank in range(1, 5):
        response = person.get(f'/api/study/me/cases/{rank}')
        assert response.status_code == 200
        data = response.json()
        assert data['sources']['website'] == [{'kind': 'heading', 'text': data['texts']['website']}]
        assert 'reference' not in response.text and 'osm' not in data and data['images'] == {'satellite': False, 'osm': True}
        assert data['ai']['explanation'] == 'Begründung' and data['texts']['website'].startswith('Text')
    assert person.get('/api/study/me/cases/5').status_code == 404
    assert admin.get('/api/study/me').status_code == 401  # admin cookie jar has no participant token

    # Previously opened clients can still request the saved layout.
    path = '/api/study/me/cases/1/prepared-text'
    assert admin.post(path).status_code == 401
    assert person.post(path).json()['sources'] == person.get('/api/study/me/cases/1').json()['sources']
    assert person.post('/api/study/me/cases/5/prepared-text').status_code == 404

    # Time is summed per case over all visits, measured on the server.
    person.post('/api/study/me/events', json={'action': 'show', 'rank': 1})
    with study.db() as c:
        c.execute("UPDATE study_sessions SET current_since = current_since - interval '5 seconds' WHERE id=%s", (session_id,))
    person.post('/api/study/me/events', json={'action': 'show', 'rank': 2})
    with study.db() as c:
        c.execute("UPDATE study_sessions SET current_since = current_since - interval '3 seconds' WHERE id=%s", (session_id,))
    person.post('/api/study/me/events', json={'action': 'show', 'rank': 1})
    person.post('/api/study/me/events', json={'action': 'show', 'rank': 1})  # same case again: no new visit
    with study.db() as c:
        c.execute("UPDATE study_sessions SET current_since = current_since - interval '2 seconds' WHERE id=%s", (session_id,))
    person.post('/api/study/me/events', json={'action': 'hide'})
    with study.db() as c:
        timing = {row['rank']: row for row in c.execute('SELECT rank, active_ms, visits FROM study_entries WHERE session_id=%s', (session_id,)).fetchall()}
    assert 7000 <= timing[1]['active_ms'] < 8000 and timing[1]['visits'] == 2
    assert 3000 <= timing[2]['active_ms'] < 4000 and timing[2]['visits'] == 1

    # Questions are answered in the language of the test run.
    answer = person.post('/api/study/me/cases/1/chat', json={'question': 'Why this class?'})
    assert answer.json() == {'question': 'Why this class?', 'answer': 'Antwort aus den Quellen.', 'fallback': None}
    assert 'in English' in study.prompts[-1]
    assert person.post('/api/study/me/cases/1/chat', json={'question': '   '}).status_code == 422

    import classification_api
    import uni_mainz

    model = 'uni-mainz/DeepSeek V4.1 Flash'

    def limit(*args, **kwargs):
        raise classification_api.OpenAILimitError('OpenAI API credits exhausted', 'credit_balance_exhausted')

    def deepseek(connection, selected, prompt, content, *, clue, commit):
        assert selected == model and 'in English' in prompt and clue and not commit
        assert 'Why this class?' in content[0]['text']
        return SimpleNamespace(model=model), 'DeepSeek answer'

    with monkeypatch.context() as patch:
        patch.setattr(classification_api, 'model_call', limit)
        patch.setattr(uni_mainz, 'list_models', lambda: [
            {'id': 'uni-mainz/qwen', 'name': 'Qwen'}, {'id': model, 'name': 'DeepSeek V4.1 Flash'},
        ])
        patch.setattr(uni_mainz, 'chat_call', deepseek)
        reply = person.post('/api/study/me/cases/1/chat', json={'question': 'What are the clues?'})
    assert reply.status_code == 200
    assert reply.json() == {'question': 'What are the clues?', 'answer': 'DeepSeek answer', 'fallback': 'quota'}
    assert person.get('/api/study/me/cases/1').json()['entry']['messages'] == [answer.json(), reply.json()]

    # Decisions need class, certainty and rationale; finishing needs all cases decided.
    assert person.post('/api/study/me/cases/1/decision', json={'final_code': 'G', 'certainty': 4, 'rationale': ' '}).status_code == 422
    for sources in ([], ['web', 'web'], ['none', 'web'], ['unknown']):
        assert person.post('/api/study/me/cases/1/decision', json={'final_code': 'G', 'certainty': 4, 'rationale': 'x', 'useful_sources': sources}).status_code == 422
    assert person.post('/api/study/me/finish-cases').status_code == 409
    with study.db() as c:
        order = {row['rank']: row['position'] for row in c.execute('SELECT rank, position FROM study_entries WHERE session_id=%s', (session_id,)).fetchall()}
    truth = {position: (reference, ai) for position, reference, ai, _ in ITEMS}
    for rank, position in order.items():
        reference, ai = truth[position]
        # Participant accepts every suggestion except for position 1, where the wrong suggestion is detected.
        final = reference if position == 1 else ai
        result = person.post(f'/api/study/me/cases/{rank}/decision', json={'final_code': final, 'certainty': 5 if final == reference else 2, 'rationale': 'Quellen geprüft', 'useful_sources': ['web', 'ai']})
        assert result.json()['decision'] == ('corrected' if final != ai else 'confirmed')
        path = f'/api/study/me/cases/{rank}'
        assert person.get(path).status_code == 409
        assert person.post(path + '/prepared-text').status_code == 409
        assert person.post(path + '/chat', json={'question': 'Why?'}).status_code == 409
        assert person.post('/api/study/me/events', json={'action': 'show', 'rank': rank}).status_code == 409
        assert person.post(path + '/decision', json={'final_code': 'G', 'certainty': 4, 'rationale': 'Retry'}).status_code == 409
    assert person.post('/api/study/me/finish-cases').status_code == 200
    assert person.post('/api/study/me/cases/1/decision', json={'final_code': 'A', 'certainty': 1, 'rationale': 'x'}).status_code == 409
    assert person.get('/api/study/me').json()['status'] == 'questionnaire'

    # Questionnaire blocks are validated, persisted in order and restored on reload.
    tlx = {'mental': 60, 'physical': 10, 'temporal': 40, 'performance': 30, 'effort': 50, 'frustration': 20}
    collaboration = {'trust': 4, 'rely': 3, 'assess': 2, 'usability': 4}
    prior = {'classification': 'rarely', 'chatbots': 'weekly'}
    open_questions = {'helped': 'Die Bildquellen halfen.', 'followed': 'Ich habe die Begründungen geprüft.'}

    def save_block(block, answers):
        return person.put('/api/study/me/questionnaire', json={'block': block, 'answers': answers})

    assert save_block('collaboration', collaboration).status_code == 409
    assert save_block('tlx', {**tlx, 'mental': 62}).status_code == 422
    assert save_block('tlx', tlx).status_code == 200
    assert person.get('/api/study/me').json()['questionnaire_draft'] == {'tlx': tlx}
    assert save_block('open_questions', open_questions).status_code == 409
    assert save_block('collaboration', collaboration).status_code == 200
    assert save_block('helpfulness', {}).status_code == 422
    assert save_block('prior_knowledge', prior).status_code == 200
    assert save_block('open_questions', open_questions).status_code == 200
    assert save_block('open_questions', open_questions).status_code == 409
    assert person.get('/api/study/me').json()['status'] == 'completed'
    assert person.post('/api/study/access', json={'code': code}).status_code == 410

    # Dashboard includes the finished test run.
    evaluation = admin.get('/api/study/admin/evaluation').json()
    metrics = evaluation['metrics']
    assert metrics['sessions'] == 1 and metrics['decisions'] == 4
    assert metrics['outcomes'] == {'confirmed': 2, 'harmed': 0, 'detected': 1, 'adopted': 1, 'other_wrong': 0}
    assert metrics['groups']['ai_wrong']['human_correct'] == 1 and metrics['groups']['final_correct']['certainty_normalized']['mean'] == 1.0
    assert metrics['groups']['final_wrong']['certainty_normalized']['mean'] == 0.25
    assert metrics['questionnaire']['raw_tlx']['mean'] == pytest.approx(35)
    cells = {(c['ai'], c['difficulty']): c for c in metrics['cells']}
    assert cells[('ai_correct', 'easy')]['n'] == 1 and cells[('ai_correct', 'hard')]['n'] == 1
    assert cells[('ai_wrong', 'easy')]['outcomes']['detected'] == 1 and cells[('ai_wrong', 'easy')]['human_accuracy'] == 1
    assert cells[('ai_wrong', 'hard')]['outcomes']['adopted'] == 1 and cells[('ai_wrong', 'hard')]['human_accuracy'] == 0
    assert metrics['unassigned'] == 0
    detail = admin.get(f'/api/study/admin/sessions/{session_id}').json()
    assert detail['session']['name'] == 'Testlauf' and detail['session']['participant_code'] == 'P01'
    assert detail['session']['accuracy'] == 0.75 and detail['questionnaire']['usability'] == 4
    assert detail['questionnaire']['answers'] == {
        'tlx': tlx, 'usability': 4, 'collaboration': collaboration,
        'prior_knowledge': prior, 'open_questions': open_questions,
    }
    with study.db() as c:
        assert c.execute('SELECT questionnaire_draft FROM study_sessions WHERE id=%s', (session_id,)).fetchone()['questionnaire_draft'] == {}
    assert next(e for e in detail['entries'] if e['position'] == 0)['changes'] == 0
    assert [e['action'] for e in detail['events']][:3] == ['created', 'access', 'start']
    started, = [e for e in detail['events'] if e['action'] == 'start']
    assert started['data'] == {'consent': True, 'consent_version': '2026-12-19', 'intro': 'pretest'}
    entries_csv = admin.get('/api/study/admin/export', params={'kind': 'entries'})
    assert entries_csv.headers['content-type'].startswith('text/csv') and 'participant_code' in entries_csv.text and entries_csv.text.count('\n') == 5
    assert 'ai_wrong_hard' in entries_csv.text
    questionnaire_csv = admin.get('/api/study/admin/export', params={'kind': 'questionnaires'}).text
    assert all(value in questionnaire_csv for value in ('tlx_mental', 'collaboration_trust', 'helpfulness_clues', 'prior_knowledge_chatbots', 'open_questions_helped', open_questions['helped']))
    assert len(admin.get('/api/study/admin/export', params={'all_sessions': True}).json()['sessions']) == 1

    # Aborting invalidates the participant's access; deleting removes all data of a test run.
    extra = admin.post('/api/study/admin/sessions', json={'case_set_id': case_set['id'], 'participant_code': 'P99'}).json()
    person2 = TestClient(main.app, headers=ORIGIN)
    regenerated = admin.post(f"/api/study/admin/sessions/{extra['id']}/code").json()['access_code']
    assert person2.post('/api/study/access', json={'code': extra['access_code']}).status_code == 401
    assert person2.post('/api/study/access', json={'code': regenerated}).status_code == 200
    assert admin.post(f"/api/study/admin/sessions/{extra['id']}/abort").status_code == 200
    assert person2.get('/api/study/me').status_code == 401
    assert person2.post('/api/study/access', json={'code': regenerated}).status_code == 410
    assert admin.delete(f"/api/study/admin/sessions/{extra['id']}").status_code == 200
    assert len(admin.get('/api/study/admin/sessions').json()['items']) == 1

    # A classification run used by the study cannot be deleted.
    deleted = admin.delete(f'/api/classification/runs/{study.run_id}')
    assert deleted.status_code == 409 and 'Nutzerstudie' in deleted.json()['detail']

    # Codes of individual test runs can be displayed again by admins.
    assert admin.get('/api/study/admin/sessions').json()['items'][0]['access_code'] == code

    # A shared code starts a separate test run with the next participant code for every person.
    invite = admin.post('/api/study/admin/invites', json={'case_set_id': case_set['id'], 'language': 'de', 'name': 'Gemeinsame Studie'})
    assert invite.status_code == 201
    shared = invite.json()['access_code']
    first, second, third = (TestClient(main.app, headers=ORIGIN) for _ in range(3))
    assert first.post('/api/study/access', json={'code': shared}).json()['status'] == 'created'
    assert second.post('/api/study/access', json={'code': shared.lower()}).status_code == 200
    codes = [first.get('/api/study/me').json()['participant_code'], second.get('/api/study/me').json()['participant_code']]
    assert codes == ['P02', 'P03']
    assert first.post('/api/study/me/start', json={'consent': True}).status_code == 200 and second.get('/api/study/me').json()['status'] == 'created'
    listed = admin.get('/api/study/admin/invites').json()['items'][0]
    assert listed['access_code'] == shared and listed['sessions'] == 2 and listed['active'] is True
    assert listed['name'] == 'Gemeinsame Studie'
    assert admin.put(f"/api/study/admin/invites/{listed['id']}/name", json={'name': 'Studie – neu'}).status_code == 200
    invited = {item['participant_code']: item for item in admin.get('/api/study/admin/sessions').json()['items'] if item['invite_id'] == listed['id']}
    assert {item['invite_name'] for item in invited.values()} == {'Studie – neu'}
    session_path = f"/api/study/admin/sessions/{invited['P02']['id']}"
    assert admin.put(f'{session_path}/name', json={'name': 'Eigener Sitzungsname'}).status_code == 200
    named = admin.get(session_path).json()['session']
    assert named['name'] == 'Eigener Sitzungsname' and named['participant_code'] == 'P02'
    assert admin.post(f"/api/study/admin/invites/{listed['id']}/active", json={'active': False}).status_code == 200
    assert third.post('/api/study/access', json={'code': shared}).status_code == 410
    assert admin.delete(f"/api/study/admin/invites/{listed['id']}").status_code == 200
    remaining = admin.get('/api/study/admin/sessions').json()['items']
    assert sorted(item['participant_code'] for item in remaining) == ['P01', 'P02', 'P03'] and all(item['invite_id'] is None for item in remaining)
    assert first.get('/api/study/me').json()['status'] == 'running'

    # Balanced rotation: P01 gets sequence 1, P02 sequence 2 … of a Williams design over the case set positions.
    import study_api
    rotation = admin.post('/api/study/admin/case-sets', json={**body, 'name': 'Rotation', 'positions': [0, 1, 2, 3], 'order_mode': 'balanced'}).json()
    assert rotation['order_mode'] == 'balanced'
    shared_rotation = admin.post('/api/study/admin/invites', json={'case_set_id': rotation['id']}).json()['access_code']
    orders = []
    for _ in range(5):
        client = TestClient(main.app, headers=ORIGIN)
        client.post('/api/study/access', json={'code': shared_rotation})
        client.post('/api/study/me/start', json={'consent': True})
        orders.append([client.get(f'/api/study/me/cases/{rank}').json()['name'] for rank in range(1, 5)])
    expected = [[f'Firma {[0, 1, 2, 3][i]}' for i in row] for row in study_api.williams(4)]
    assert orders[:4] == expected and orders[4] == expected[0]
    listed = [item for item in admin.get('/api/study/admin/sessions').json()['items'] if item['case_set_id'] == rotation['id']]
    assert sorted(item['order_index'] for item in listed) == [0, 0, 1, 2, 3] and all(item['order_mode'] == 'balanced' for item in listed)

    # Deleting a fallset also removes completed studies, dependent data, and access.
    own_invite = admin.post('/api/study/admin/invites', json={'case_set_id': case_set['id']}).json()
    deleted_sessions = [item['id'] for item in remaining]
    with study.db() as c:
        for table in ('study_entries', 'study_events', 'study_questionnaires', 'study_access_tokens'):
            assert c.execute(f'SELECT 1 FROM {table} WHERE session_id=%s LIMIT 1', (session_id,)).fetchone()
    assert admin.delete(f"/api/study/admin/case-sets/{case_set['id']}").status_code == 200
    assert admin.delete(f"/api/study/admin/case-sets/{case_set['id']}").status_code == 404
    assert {item['id'] for item in admin.get('/api/study/admin/case-sets').json()['items']} == {rotation['id'], copy.json()['id']}
    assert len(admin.get('/api/study/admin/sessions').json()['items']) == 5
    assert person.get('/api/study/me').status_code == 401
    assert first.get('/api/study/me').status_code == 401
    for access_code in (code, own_invite['access_code']):
        assert third.post('/api/study/access', json={'code': access_code}).status_code == 401
    with study.db() as c:
        for table in ('study_entries', 'study_events', 'study_questionnaires', 'study_access_tokens'):
            assert not c.execute(f'SELECT 1 FROM {table} WHERE session_id=ANY(%s::uuid[]) LIMIT 1', (deleted_sessions,)).fetchone()
        assert c.execute('SELECT count(*) AS n FROM classification_run_items WHERE run_id=%s', (study.run_id,)).fetchone()['n'] == 7


def test_historical_pilot_runs_are_inactive(study):
    admin = TestClient(main.app, headers=ORIGIN)
    person = TestClient(main.app, headers=ORIGIN)
    case_set_id = admin.post('/api/study/admin/case-sets', json={
        'name': 'Historisch', 'run_id': str(study.run_id), 'positions': [0],
    }).json()['id']
    payload = {'case_set_id': case_set_id, 'participant_code': 'P01'}
    assert admin.post('/api/study/admin/sessions', json={**payload, 'pilot': True}).status_code == 422
    assert admin.post('/api/study/admin/invites', json={'case_set_id': case_set_id, 'pilot': True}).status_code == 422
    session = admin.post('/api/study/admin/sessions', json=payload).json()
    invite = admin.post('/api/study/admin/invites', json={'case_set_id': case_set_id}).json()
    assert person.post('/api/study/access', json={'code': session['access_code']}).status_code == 200
    assert person.post('/api/study/me/start', json={'consent': True}).status_code == 200
    assert person.post('/api/study/me/cases/1/decision', json={'final_code': 'G', 'certainty': 4, 'rationale': 'Quellen geprüft'}).status_code == 200
    assert person.post('/api/study/me/finish-cases').status_code == 200
    with study.db() as c:
        c.execute('UPDATE study_sessions SET pilot=true WHERE id=%s', (session['id'],))
        c.execute('UPDATE study_invites SET pilot=true WHERE id=%s', (invite['id'],))
    assert person.get('/api/study/me').status_code == 401
    for code in (session['access_code'], invite['access_code']):
        assert person.post('/api/study/access', json={'code': code}).status_code == 401
    assert admin.get('/api/study/admin/sessions').json()['items'] == []
    assert admin.get('/api/study/admin/invites').json()['items'] == []
    assert admin.get('/api/study/admin/evaluation', params={'include_pilot': True}).json()['metrics']['sessions'] == 0
    archived, = admin.get('/api/study/admin/export', params={'all_sessions': True}).json()['sessions']
    assert archived['id'] == session['id'] and archived['pilot']
    assert admin.get('/api/study/admin/case-sets').json()['items'][0]['sessions'] == 0
    assert admin.post('/api/study/admin/sessions', json=payload).status_code == 201


def test_study_tables_are_created_on_first_use():
    url = os.environ.get('TEST_DATABASE_URL')
    if not url:
        pytest.skip('TEST_DATABASE_URL fehlt')
    import study_api
    url = url.replace('-pooler.', '.')
    schema = 'study_schema_' + uuid.uuid4().hex
    with psycopg.connect(url, autocommit=True) as c:
        c.execute(f'CREATE SCHEMA {schema}')
    try:
        with psycopg.connect(url, options=f'-c search_path={schema}', row_factory=dict_row) as c:
            c.execute(Path(study_api.__file__).with_name('schema.sql').read_text().split(study_api.SCHEMA_MARKER)[0])
            assert c.execute("SELECT to_regclass('study_sessions') AS t").fetchone()['t'] is None
            study_api._schema_ready = False
            study_api.ensure_schema(c)
            study_api.ensure_schema(c)
            assert c.execute("SELECT to_regclass('study_sessions') AS t").fetchone()['t'] is not None
            assert c.execute("SELECT count(*) AS n FROM study_case_sets").fetchone()['n'] == 0
    finally:
        with psycopg.connect(url, autocommit=True) as c:
            c.execute(f'DROP SCHEMA {schema} CASCADE')


def test_existing_study_tables_are_upgraded():
    url = os.environ.get('TEST_DATABASE_URL')
    if not url:
        pytest.skip('TEST_DATABASE_URL fehlt')
    import study_api
    url = url.replace('-pooler.', '.')
    schema = 'study_upgrade_' + uuid.uuid4().hex
    with psycopg.connect(url, autocommit=True) as c:
        c.execute(f'CREATE SCHEMA {schema}')
    try:
        with psycopg.connect(url, options=f'-c search_path={schema}', row_factory=dict_row) as c:
            c.execute(Path(study_api.__file__).with_name('schema.sql').read_text())
            # State of the first release: no shared codes and no stored access codes.
            c.execute('ALTER TABLE study_sessions DROP COLUMN invite_id, DROP COLUMN access_code, DROP COLUMN questionnaire_draft')
            c.execute('ALTER TABLE study_case_sets DROP COLUMN difficulty, DROP COLUMN order_mode')
            c.execute('ALTER TABLE study_sessions DROP COLUMN order_index')
            c.execute('ALTER TABLE study_case_sets DROP COLUMN intro')
            c.execute('ALTER TABLE study_entries DROP COLUMN useful_sources')
            c.execute('DROP TABLE study_invites')
            study_api._schema_ready = False
            study_api.ensure_schema(c)
            assert c.execute("SELECT to_regclass('study_invites') AS t").fetchone()['t'] is not None
            columns = {row['column_name'] for row in c.execute("SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='study_sessions'").fetchall()}
            assert {'invite_id', 'access_code', 'questionnaire_draft'} <= columns
            assert c.execute("SELECT count(*) AS n FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='study_case_sets' AND column_name='difficulty'").fetchone()['n'] == 1
            c.execute('ALTER TABLE study_sessions DROP COLUMN name; ALTER TABLE study_invites DROP COLUMN name')
            study_api._schema_ready = False
            study_api.ensure_schema(c)
            assert c.execute('SELECT name FROM study_sessions UNION ALL SELECT name FROM study_invites').fetchall() == []
    finally:
        with psycopg.connect(url, autocommit=True) as c:
            c.execute(f'DROP SCHEMA {schema} CASCADE')


def test_williams_design_is_balanced():
    import study_api
    for n in (4, 5, 8):
        rows = study_api.williams(n)
        repeats = len(rows) // n
        assert all(sorted(column) == sorted(list(range(n)) * repeats) for column in zip(*rows))
        follows = {}
        for row in rows:
            for a, b in zip(row, row[1:]):
                follows[(a, b)] = follows.get((a, b), 0) + 1
        assert len(follows) == n * (n - 1) and len(set(follows.values())) == 1
    assert study_api.balanced_order(list('ABCD'), 'P02', 0) == (['B', 'C', 'A', 'D'], 1)
    assert study_api.balanced_order(list('ABCD'), 'TEST', 6)[1] == 2


def test_case_pairs_follow_the_study_design():
    import study_api
    cases = [727, 585, 758, 219, 169, 176, 326, 230]
    # Table 4 of the study design (19.12.2026).
    expected = [
        [727, 219, 326, 176, 585, 758, 230, 169], [219, 169, 585, 326, 758, 176, 727, 230],
        [169, 230, 758, 585, 176, 326, 219, 727], [230, 727, 176, 758, 326, 585, 169, 219],
        [585, 758, 230, 169, 727, 219, 326, 176], [758, 176, 727, 230, 219, 169, 585, 326],
        [176, 326, 219, 727, 169, 230, 758, 585], [326, 585, 169, 219, 230, 727, 176, 758],
    ]
    assert [study_api.balanced_order(cases, f'P{i:02d}', 0, 'paired')[0] for i in range(1, 9)] == expected
    assert study_api.balanced_order(cases, 'P09', 0, 'paired') == (expected[0], 0)


def test_workshop_case_set(study):
    admin = TestClient(main.app, headers=ORIGIN)
    person = TestClient(main.app, headers=ORIGIN)
    body = {'name': 'Workshop', 'run_id': str(study.run_id), 'positions': [0, 1, 2, 3], 'order_mode': 'paired', 'intro': 'workshop'}
    assert admin.post('/api/study/admin/case-sets', json={**body, 'positions': [0, 1, 2]}).status_code == 422
    case_set = admin.post('/api/study/admin/case-sets', json=body).json()
    assert (case_set['order_mode'], case_set['intro']) == ('paired', 'workshop')
    assert admin.post(f"/api/study/admin/case-sets/{case_set['id']}/copy").json()['intro'] == 'workshop'
    created = admin.post('/api/study/admin/sessions', json={'case_set_id': case_set['id'], 'participant_code': 'P01'}).json()
    person.post('/api/study/access', json={'code': created['access_code']})
    assert person.get('/api/study/me').json()['intro'] == 'workshop'
    person.post('/api/study/me/start', json={'consent': True})
    assert [item['name'] for item in person.get('/api/study/me').json()['cases']] == ['Firma 0', 'Firma 3', 'Firma 1', 'Firma 2']
    # A page opened before the update does not send the new field yet.
    decision = {'final_code': 'G', 'certainty': 4, 'rationale': 'x'}
    assert person.post('/api/study/me/cases/1/decision', json=decision).status_code == 200
    assert person.post('/api/study/me/cases/2/decision', json={**decision, 'useful_sources': ['none']}).status_code == 200
    entries = admin.get(f"/api/study/admin/sessions/{created['id']}").json()['entries']
    assert [item['useful_sources'] for item in entries] == [None, ['none'], None, None]
    exported = list(csv.DictReader(io.StringIO(admin.get('/api/study/admin/export?kind=entries&all_sessions=true').text.lstrip('\ufeff'))))
    assert [row['useful_sources'] for row in exported] == ['', 'none', '', '']
